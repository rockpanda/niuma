#import <AppKit/AppKit.h>
#import <Security/Security.h>
#import <sys/stat.h>

static NSString * const WorkbenchAddress = @"http://127.0.0.1:4177/";

static NSURL *runtimeURL(void) {
    return [[NSBundle.mainBundle.bundleURL URLByAppendingPathComponent:@"Contents/Helpers" isDirectory:YES]
            URLByAppendingPathComponent:@"node"];
}

static NSURL *entryURL(void) {
    return [NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"workbench/desktop-entry.mjs"];
}

static NSTask *workbenchTask(NSArray<NSString *> *arguments) {
    NSTask *task = [[NSTask alloc] init];
    task.executableURL = runtimeURL();
    task.arguments = [@[entryURL().path] arrayByAddingObjectsFromArray:arguments];
    task.environment = @{
        @"HOME": NSHomeDirectory(),
        @"PATH": @"/usr/bin:/bin",
        @"TMPDIR": NSTemporaryDirectory()
    };
    return task;
}

static NSString *newOwnerKey(void) {
    uint8_t bytes[24];
    if (SecRandomCopyBytes(kSecRandomDefault, sizeof(bytes), bytes) != errSecSuccess) return nil;
    NSMutableString *key = [NSMutableString stringWithCapacity:sizeof(bytes) * 2];
    for (NSUInteger i = 0; i < sizeof(bytes); i++) [key appendFormat:@"%02x", bytes[i]];
    return key;
}

@interface Launcher : NSObject <NSApplicationDelegate>
@property(nonatomic, strong) NSURL *supportURL;
@property(nonatomic, strong) NSMutableDictionary<NSString *, NSString *> *settings;
@property(nonatomic, strong) NSTask *server;
@property(nonatomic, strong) NSFileHandle *serverInput;
@property(nonatomic, strong) NSStatusItem *statusItem;
@property(nonatomic) BOOL ready;
@property(nonatomic) BOOL openModelSettingsWhenReady;
@property(nonatomic) BOOL quitting;
@end

@implementation Launcher

- (NSURL *)settingsURL {
    return [self.supportURL URLByAppendingPathComponent:@"settings.json"];
}

- (void)showMessage:(NSString *)title detail:(NSString *)detail {
    [NSApp activateIgnoringOtherApps:YES];
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = title;
    alert.informativeText = detail ?: @"";
    [alert addButtonWithTitle:@"好"];
    [alert runModal];
}

- (BOOL)saveSettings:(NSDictionary<NSString *, NSString *> *)settings error:(NSError **)error {
    NSData *bytes = [NSJSONSerialization dataWithJSONObject:settings options:0 error:error];
    return bytes && [bytes writeToURL:self.settingsURL options:NSDataWritingAtomic error:error];
}

- (BOOL)loadSettings {
    NSFileManager *files = NSFileManager.defaultManager;
    NSURL *support = [[files URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask] firstObject];
    NSURL *desktop = [[support URLByAppendingPathComponent:@"牛马罗盘" isDirectory:YES]
                      URLByAppendingPathComponent:@"桌面版" isDirectory:YES];
    NSURL *legacyDesktop = [support URLByAppendingPathComponent:@"NiumaCompass" isDirectory:YES];
    BOOL hasNew = [files fileExistsAtPath:[desktop URLByAppendingPathComponent:@"settings.json"].path];
    BOOL hasLegacy = [files fileExistsAtPath:[legacyDesktop URLByAppendingPathComponent:@"settings.json"].path];
    // The existing listening workspace is never opened for writes by this app.
    self.supportURL = (!hasNew && hasLegacy) ? legacyDesktop : desktop;
    NSError *error;
    if (![files createDirectoryAtURL:self.supportURL withIntermediateDirectories:YES
                           attributes:@{NSFilePosixPermissions: @0700} error:&error]) {
        [self showMessage:@"无法创建本地数据目录" detail:error.localizedDescription];
        return NO;
    }
    if ([files fileExistsAtPath:self.settingsURL.path]) {
        NSData *bytes = [NSData dataWithContentsOfURL:self.settingsURL options:0 error:&error];
        id saved = bytes ? [NSJSONSerialization JSONObjectWithData:bytes options:0 error:&error] : nil;
        if (![saved isKindOfClass:NSDictionary.class]) {
            [self showMessage:@"无法读取桌面设置" detail:error.localizedDescription];
            return NO;
        }
        self.settings = [NSMutableDictionary dictionary];
        for (NSString *name in @[@"ownerKey", @"model", @"modelURL", @"apiKey"]) {
            id value = saved[name];
            if ([value isKindOfClass:NSString.class]) self.settings[name] = value;
        }
        if (self.settings[@"ownerKey"].length < 24) {
            [self showMessage:@"桌面设置中的所有者口令无效" detail:@"请检查本地 settings.json。"];
            return NO;
        }
        return YES;
    }
    NSString *ownerKey = newOwnerKey();
    if (!ownerKey) {
        [self showMessage:@"无法生成所有者口令" detail:@"请重新打开应用。"];
        return NO;
    }
    self.settings = [@{@"ownerKey": ownerKey} mutableCopy];
    if ([self saveSettings:self.settings error:&error]) return YES;
    [self showMessage:@"无法保存桌面设置" detail:error.localizedDescription];
    return NO;
}

- (NSMenu *)actions {
    NSMenu *menu = [[NSMenu alloc] initWithTitle:@"牛马罗盘"];
    for (NSArray<NSString *> *entry in @[
        @[@"打开工作台", @"openWorkbench:", @"o"],
        @[@"AI 模型设置…", @"configureModel:", @","],
        @[@"复制所有者口令", @"copyOwnerKey:", @""],
        @[@"打开数据目录", @"showData:", @""],
        @[@"退出牛马罗盘", @"quit:", @"q"]
    ]) {
        if ([entry[1] isEqualToString:@"quit:"]) [menu addItem:NSMenuItem.separatorItem];
        NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:entry[0]
            action:NSSelectorFromString(entry[1]) keyEquivalent:entry[2]];
        item.target = self;
        [menu addItem:item];
    }
    return menu;
}

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    NSMenu *mainMenu = [[NSMenu alloc] init];
    NSMenuItem *appMenu = [[NSMenuItem alloc] initWithTitle:@"牛马罗盘" action:nil keyEquivalent:@""];
    appMenu.submenu = [self actions];
    [mainMenu addItem:appMenu];
    NSApp.mainMenu = mainMenu;
    self.statusItem = [NSStatusBar.systemStatusBar statusItemWithLength:NSVariableStatusItemLength];
    self.statusItem.button.title = @"罗盘";
    self.statusItem.menu = [self actions];
    if (![self loadSettings]) {
        [NSApp terminate:nil];
        return;
    }
    [self startServer:YES];
}

- (void)startServer:(BOOL)openWhenReady {
    if (self.server || self.quitting) return;
    NSTask *task = workbenchTask(@[]);
    NSMutableDictionary *env = [task.environment mutableCopy];
    env[@"NIUMA_PORT"] = @"4177";
    env[@"NIUMA_DESKTOP_PERSONAL"] = @"1";
    env[@"NIUMA_IM_AUTO_AI"] = @"0";
    env[@"NIUMA_DATA_DIR"] = [self.supportURL URLByAppendingPathComponent:@"data" isDirectory:YES].path;
    env[@"NIUMA_OWNER_KEY"] = self.settings[@"ownerKey"];
    env[@"NIUMA_AI_BASE_URL"] = self.settings[@"modelURL"];
    env[@"NIUMA_AI_MODEL"] = self.settings[@"model"];
    env[@"NIUMA_AI_API_KEY"] = self.settings[@"apiKey"];
    task.environment = env;

    NSPipe *lifetime = [NSPipe pipe];
    NSPipe *output = [NSPipe pipe];
    NSURL *logURL = [self.supportURL URLByAppendingPathComponent:@"server.log"];
    if (![NSFileManager.defaultManager createFileAtPath:logURL.path contents:nil attributes:@{NSFilePosixPermissions: @0600}]) {
        [self showMessage:@"无法写入运行日志" detail:logURL.path];
        return;
    }
    NSError *error;
    NSFileHandle *log = [NSFileHandle fileHandleForWritingToURL:logURL error:&error];
    if (!log) {
        [self showMessage:@"无法打开运行日志" detail:error.localizedDescription];
        return;
    }
    task.standardInput = lifetime;
    task.standardOutput = output;
    task.standardError = log;

    self.server = task;
    self.serverInput = lifetime.fileHandleForWriting;
    self.ready = NO;
    NSFileHandle *reader = output.fileHandleForReading;
    NSMutableData *received = [NSMutableData data];
    __weak Launcher *weakSelf = self;
    __weak NSTask *weakTask = task;
    reader.readabilityHandler = ^(NSFileHandle *handle) {
        NSData *chunk = handle.availableData;
        if (!chunk.length) handle.readabilityHandler = nil;
        dispatch_async(dispatch_get_main_queue(), ^{
            Launcher *launcher = weakSelf;
            if (!launcher || !weakTask || launcher.server != weakTask || launcher.ready || !chunk.length) return;
            [received appendData:chunk];
            NSString *line = [[NSString alloc] initWithData:received encoding:NSUTF8StringEncoding];
            if ([line containsString:@"NIUMA_READY\n"]) {
                launcher.ready = YES;
                [received setLength:0];
                if (launcher.openModelSettingsWhenReady) [launcher configureModel:nil];
                else if (openWhenReady) [launcher openWorkbench:nil];
            }
        });
    };
    task.terminationHandler = ^(NSTask *ended) {
        reader.readabilityHandler = nil;
        [log closeFile];
        dispatch_async(dispatch_get_main_queue(), ^{
            Launcher *launcher = weakSelf;
            if (!launcher || launcher.server != ended) return;
            BOOL wasReady = launcher.ready;
            launcher.serverInput = nil;
            launcher.server = nil;
            launcher.ready = NO;
            if (launcher.quitting) return;
            {
                NSString *details = [NSString stringWithContentsOfURL:logURL encoding:NSUTF8StringEncoding error:NULL];
                if ([details containsString:@"端口已被占用"]) {
                    [launcher showMessage:@"工作台端口 4177 已被占用" detail:@"关闭正在使用该端口的服务，再从菜单栏点「罗盘 → 打开工作台」。"];
                } else {
                    [launcher showMessage:wasReady ? @"本地工作台已停止" : @"无法启动本地工作台"
                                    detail:@"在菜单栏「罗盘 → 打开数据目录」可以查看 server.log。"];
                }
            }
        });
    };

    if (![task launchAndReturnError:&error]) {
        reader.readabilityHandler = nil;
        [log closeFile];
        self.server = nil;
        self.serverInput = nil;
        [self showMessage:@"无法运行桌面组件" detail:error.localizedDescription];
    }
}

- (void)openWorkbench:(id)sender {
    if (self.ready && self.server.running) {
        [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:WorkbenchAddress]];
    } else if (!self.server && self.settings) {
        [self startServer:YES];
    }
}

- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible {
    [self openWorkbench:nil];
    return NO;
}

- (void)stopServer {
    NSFileHandle *input = self.serverInput;
    self.serverInput = nil;
    [input closeFile];
}

- (void)configureModel:(id)sender {
    if (!self.settings) return;
    if (self.ready && self.server.running) {
        self.openModelSettingsWhenReady = NO;
        NSString *address = [WorkbenchAddress stringByAppendingString:@"?settings=ai"];
        [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:address]];
    } else {
        self.openModelSettingsWhenReady = YES;
        if (!self.server) [self startServer:NO];
    }
}

- (void)copyOwnerKey:(id)sender {
    if (!self.settings[@"ownerKey"]) return;
    NSPasteboard *pasteboard = NSPasteboard.generalPasteboard;
    [pasteboard clearContents];
    [pasteboard setString:self.settings[@"ownerKey"] forType:NSPasteboardTypeString];
}

- (void)showData:(id)sender {
    if (self.supportURL) [NSWorkspace.sharedWorkspace openURL:self.supportURL];
}

- (void)quit:(id)sender {
    [NSApp terminate:nil];
}

- (void)applicationWillTerminate:(NSNotification *)notification {
    self.quitting = YES;
    [self stopServer];
}
@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        umask(0077);
        if (argc==2 && strcmp(argv[1],"--self-test")==0) {
            NSTask *task = workbenchTask(@[@"--self-test"]);
            NSError *error;
            if (![task launchAndReturnError:&error]) {
                fprintf(stderr,"%s\n",error.localizedDescription.UTF8String);
                return 1;
            }
            [task waitUntilExit];
            return task.terminationStatus;
        }
        NSApplication *app = NSApplication.sharedApplication;
        Launcher *launcher = [[Launcher alloc] init];
        app.delegate = launcher;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        [app run];
        return 0;
    }
}
