#import <AppKit/AppKit.h>
#import <Security/Security.h>
#import <sys/stat.h>

#if defined(NIUMA_LOCAL_RELEASE)
static NSString * const Address = @"http://127.0.0.1:" NIUMA_LOCAL_PORT_TEXT "/";
static NSString * const AppLabel = @"牛马罗盘本地版";
static NSString * const ListenPort = @NIUMA_LOCAL_PORT_TEXT;
#else
static NSString * const Address = @"http://127.0.0.1:64146/";
static NSString * const AppLabel = @"牛马罗盘测试版";
static NSString * const MenuLabel = @"罗盘测试";
static NSString * const ListenPort = @"64146";
#endif
static NSTask *createTask(NSArray<NSString *> *args) {
    NSTask *task = [NSTask new];
    task.executableURL = [[NSBundle.mainBundle.bundleURL URLByAppendingPathComponent:@"Contents/Helpers"] URLByAppendingPathComponent:@"node"];
    NSURL *entry = [NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"workbench/database/rc-desktop-entry.mjs"];
    task.arguments = [@[entry.path] arrayByAddingObjectsFromArray:args];
    task.environment = @{@"HOME":NSHomeDirectory(),@"PATH":@"/usr/bin:/bin",@"TMPDIR":NSTemporaryDirectory()};
#if defined(NIUMA_LOCAL_RELEASE)
    NSMutableDictionary *localEnvironment=[task.environment mutableCopy];
    localEnvironment[@"NIUMA_DESKTOP_LOCAL_RELEASE"]=@"1";
    task.environment=localEnvironment;
#endif
    return task;
}
static NSString *makeKey(void) {
    uint8_t bytes[18];
    if(SecRandomCopyBytes(kSecRandomDefault,sizeof(bytes),bytes)!=errSecSuccess)return nil;
    NSMutableString *key=[NSMutableString string];
    for(NSUInteger i=0;i<sizeof(bytes);i++)[key appendFormat:@"%02x",bytes[i]];
    return key;
}

#if defined(NIUMA_LOCAL_RELEASE)
static NSImage *menuCompass(void) {
    NSURL *url=[NSBundle.mainBundle URLForResource:@"MenuCompass" withExtension:@"png"];
    NSImage *mark=url?[[NSImage alloc] initWithContentsOfURL:url]:nil;
    if(!mark) mark=[NSImage imageWithSystemSymbolName:@"location.north.line" accessibilityDescription:@"牛马罗盘菜单"];
    mark.size=NSMakeSize(18,18);
    mark.template=YES;
    return mark;
}
#endif

@interface RCLauncher : NSObject <NSApplicationDelegate>
@property(nonatomic,strong) NSURL *support;
@property(nonatomic,strong) NSString *key;
@property(nonatomic,strong) NSTask *server;
@property(nonatomic,strong) NSFileHandle *lifetime;
@property(nonatomic,strong) NSStatusItem *status;
@property(nonatomic) BOOL ready;
@property(nonatomic) BOOL quitting;
@end
@implementation RCLauncher
- (void)alert:(NSString *)title detail:(NSString *)detail {
    [NSApp activateIgnoringOtherApps:YES];
    NSAlert *a=[NSAlert new];a.messageText=title;a.informativeText=detail;[a addButtonWithTitle:@"好"];[a runModal];
}
- (NSMenu *)actions {
    NSMenu *menu=[NSMenu new];
    NSArray *rows=@[@[@"打开工作台",NSStringFromSelector(@selector(open:)),@"o"],
#if !defined(NIUMA_LOCAL_RELEASE)
       @[@"复制登录口令",NSStringFromSelector(@selector(copyKey:)),@"c"],
#endif
       @[@"打开数据目录",NSStringFromSelector(@selector(data:)),@""],@[@"退出罗盘",NSStringFromSelector(@selector(quit:)),@"q"]];
    for(NSArray *row in rows){
        NSMenuItem *item=[[NSMenuItem alloc] initWithTitle:row[0] action:NSSelectorFromString(row[1]) keyEquivalent:row[2]];
        item.target=self;[menu addItem:item];
    }
    return menu;
}
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    NSMenu *main=[NSMenu new];NSMenuItem *item=[[NSMenuItem alloc] initWithTitle:AppLabel action:nil keyEquivalent:@""];
    item.submenu=[self actions];[main addItem:item];NSApp.mainMenu=main;
#if defined(NIUMA_LOCAL_RELEASE)
    self.status=[NSStatusBar.systemStatusBar statusItemWithLength:NSSquareStatusItemLength];
    self.status.button.image=menuCompass();
    self.status.button.imagePosition=NSImageOnly;
    self.status.button.toolTip=@"牛马罗盘";
    [self.status.button setAccessibilityLabel:@"牛马罗盘菜单"];
#else
    self.status=[NSStatusBar.systemStatusBar statusItemWithLength:NSVariableStatusItemLength];
    self.status.button.title=MenuLabel;
#endif
    self.status.menu=[self actions];
    NSURL *appSupport=[[NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask] firstObject];
    self.support=[appSupport URLByAppendingPathComponent:AppLabel isDirectory:YES];
    NSError *error;
    if(![NSFileManager.defaultManager createDirectoryAtURL:self.support withIntermediateDirectories:YES attributes:@{NSFilePosixPermissions:@0700} error:&error]){
        [self alert:@"无法创建独立数据目录" detail:error.localizedDescription];[NSApp terminate:nil];return;
    }
    struct stat sb;
    if(lstat(self.support.fileSystemRepresentation,&sb)!=0 || !S_ISDIR(sb.st_mode) || sb.st_uid!=getuid() || (sb.st_mode&0022)){
        [self alert:@"数据目录不安全" detail:@"请检查独立数据目录，不得使用符号链接或其他用户可写目录。"];[NSApp terminate:nil];return;
    }
    [self start];
}
- (void)start {
    if(self.server||self.quitting)return;
    self.key=makeKey();if(!self.key){[self alert:@"无法生成登录口令" detail:@"请重新打开罗盘。"];return;}
    NSTask *task=createTask(@[]);
    NSMutableDictionary *env=[task.environment mutableCopy];
    env[@"NIUMA_RC_DESKTOP_WORKSPACE"]=[self.support URLByAppendingPathComponent:@"workspace" isDirectory:YES].path;
    env[@"NIUMA_RC_DESKTOP_KEY"]=self.key;task.environment=env;
    NSPipe *input=[NSPipe pipe],*output=[NSPipe pipe],*errors=[NSPipe pipe];
    task.standardInput=input;task.standardOutput=output;task.standardError=errors;
    self.server=task;self.lifetime=input.fileHandleForWriting;self.ready=NO;
    NSMutableData *received=[NSMutableData data],*errorData=[NSMutableData data];
    NSFileHandle *reader=output.fileHandleForReading,*errReader=errors.fileHandleForReading;
    __weak RCLauncher *weakSelf=self;__weak NSTask *weakTask=task;
    reader.readabilityHandler=^(NSFileHandle *h){
        NSData *chunk=h.availableData;if(!chunk.length){h.readabilityHandler=nil;return;}
        dispatch_async(dispatch_get_main_queue(),^{
            RCLauncher *s=weakSelf;if(!s||s.server!=weakTask||s.quitting)return;
#if defined(NIUMA_LOCAL_RELEASE)
            if(received.length+chunk.length>4096){[received setLength:0];return;}
            [received appendData:chunk];
            while(received.length){
                NSRange eol=[received rangeOfData:[@"\n" dataUsingEncoding:NSUTF8StringEncoding]
                    options:0 range:NSMakeRange(0,received.length)];
                if(eol.location==NSNotFound)break;
                NSData *record=[received subdataWithRange:NSMakeRange(0,eol.location)];
                [received replaceBytesInRange:NSMakeRange(0,NSMaxRange(eol)) withBytes:NULL length:0];
                NSString *line=[[NSString alloc] initWithData:record encoding:NSUTF8StringEncoding];
                if(!s.ready&&[line isEqualToString:@"NIUMA_READY"]){
                    s.ready=YES;
                    [s open:nil];
                }else if(s.ready&&[line hasPrefix:@"NIUMA_OPEN "]&&line.length==54){
                    NSString *ticket=[line substringFromIndex:11];
                    NSCharacterSet *allowed=[NSCharacterSet characterSetWithCharactersInString:@"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-"];
                    if([ticket rangeOfCharacterFromSet:allowed.invertedSet].location==NSNotFound){
                        NSURL *url=[NSURL URLWithString:[Address stringByAppendingFormat:@"#niuma-open=%@",ticket]];
                        [NSWorkspace.sharedWorkspace openURL:url];
                    }
                }
            }
#else
            if(s.ready)return;
            if(received.length<4096)[received appendData:chunk];
            NSString *line=[[NSString alloc] initWithData:received encoding:NSUTF8StringEncoding];
            if([line containsString:@"NIUMA_READY\n"]){
                s.ready=YES;[received setLength:0];
                [NSApp activateIgnoringOtherApps:YES];
                NSAlert *a=[NSAlert new];a.messageText=[AppLabel stringByAppendingString:@"已启动"];
                a.informativeText=@"数据独立保存，不读取旧版或其它验收工作区。点击复制口令并打开工作台，在浏览器登录页粘贴即可。";
                [a addButtonWithTitle:@"复制口令并打开"];[a addButtonWithTitle:@"仅打开"];
                if([a runModal]==NSAlertFirstButtonReturn)[s copyKey:nil];
                [s open:nil];
            }
#endif
        });
    };
    errReader.readabilityHandler=^(NSFileHandle *h){
        NSData *chunk=h.availableData;if(!chunk.length){h.readabilityHandler=nil;return;}
        @synchronized(errorData){if(errorData.length<4096)[errorData appendData:chunk];}
    };
    task.terminationHandler=^(NSTask *ended){
        reader.readabilityHandler=nil;errReader.readabilityHandler=nil;
        dispatch_async(dispatch_get_main_queue(),^{
            RCLauncher *s=weakSelf;if(!s||s.server!=ended)return;
            s.server=nil;s.lifetime=nil;s.ready=NO;
            if(s.quitting)return;
            NSString *details;
            @synchronized(errorData){details=[[NSString alloc] initWithData:errorData encoding:NSUTF8StringEncoding];}
            if([details containsString:ListenPort])[s alert:[NSString stringWithFormat:@"端口 %@ 已被占用",ListenPort] detail:@"请先关闭使用该端口的实例，再从菜单栏打开工作台。"];
            else [s alert:@"工作台已停止" detail:@"可从菜单栏重新打开。其他罗盘工作区不受影响。"];
        });
    };
    NSError *error;
    if(![task launchAndReturnError:&error]){
        reader.readabilityHandler=nil;errReader.readabilityHandler=nil;
        self.server=nil;self.lifetime=nil;
        [self alert:@"无法启动内置运行时" detail:error.localizedDescription];
    }
}
- (void)open:(id)sender {
    if(self.ready&&self.server.running){
#if defined(NIUMA_LOCAL_RELEASE)
        [self.lifetime writeData:[@"OPEN\n" dataUsingEncoding:NSUTF8StringEncoding] error:NULL];
#else
        [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:Address]];
#endif
    }else if(!self.server)[self start];
}
#if defined(NIUMA_LOCAL_RELEASE)
- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible {
    [self open:nil];return NO;
}
#else
- (void)copyKey:(id)sender {if(self.key){[NSPasteboard.generalPasteboard clearContents];[NSPasteboard.generalPasteboard setString:self.key forType:NSPasteboardTypeString];}}
#endif
- (void)data:(id)sender {if(self.support)[NSWorkspace.sharedWorkspace openURL:self.support];}
- (void)quit:(id)sender {[NSApp terminate:nil];}
- (void)applicationWillTerminate:(NSNotification *)notification {
    self.quitting=YES;[self.lifetime closeFile];
    if(self.server.running)[self.server terminate];
}
@end

int main(int argc,const char *argv[]){
    @autoreleasepool {
        umask(0077);
        if(argc==2&&strcmp(argv[1],"--self-test")==0){
#if defined(NIUMA_LOCAL_RELEASE)
            NSURL *resource=[NSBundle.mainBundle URLForResource:@"MenuCompass" withExtension:@"png"];
            NSImage *source=resource?[[NSImage alloc] initWithContentsOfURL:resource]:nil;
            NSImage *glyph=menuCompass();
            if(!source||!glyph.isTemplate||glyph.size.width!=18||glyph.size.height!=18){
                fprintf(stderr,"Missing or invalid menu bar icon\n");return 1;
            }
#endif
            NSTask *task=createTask(@[@"--self-test"]);NSError *error;
            if(![task launchAndReturnError:&error]){fprintf(stderr,"%s\n",error.localizedDescription.UTF8String);return 1;}
            [task waitUntilExit];return task.terminationStatus;
        }
        NSApplication *app=NSApplication.sharedApplication;
        RCLauncher *launcher=[RCLauncher new];app.delegate=launcher;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];[app run];
    }
    return 0;
}
