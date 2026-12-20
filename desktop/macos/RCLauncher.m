#import <AppKit/AppKit.h>
#import <Security/Security.h>
#import <sys/stat.h>

static NSString * const Address = @"http://127.0.0.1:64146/";
static NSTask *createTask(NSArray<NSString *> *args) {
    NSTask *task = [NSTask new];
    task.executableURL = [[NSBundle.mainBundle.bundleURL URLByAppendingPathComponent:@"Contents/Helpers"] URLByAppendingPathComponent:@"node"];
    NSURL *entry = [NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"workbench/database/rc-desktop-entry.mjs"];
    task.arguments = [@[entry.path] arrayByAddingObjectsFromArray:args];
    task.environment = @{@"HOME":NSHomeDirectory(),@"PATH":@"/usr/bin:/bin",@"TMPDIR":NSTemporaryDirectory()};
    return task;
}
static NSString *makeKey(void) {
    uint8_t bytes[18];
    if(SecRandomCopyBytes(kSecRandomDefault,sizeof(bytes),bytes)!=errSecSuccess)return nil;
    NSMutableString *key=[NSMutableString string];
    for(NSUInteger i=0;i<sizeof(bytes);i++)[key appendFormat:@"%02x",bytes[i]];
    return key;
}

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
    for(NSArray *row in @[@[@"打开工作台",NSStringFromSelector(@selector(open:)),@"o"],@[@"复制登录口令",NSStringFromSelector(@selector(copyKey:)),@"c"],@[@"打开测试数据目录",NSStringFromSelector(@selector(data:)),@""],@[@"退出测试版",NSStringFromSelector(@selector(quit:)),@"q"]]){
        NSMenuItem *item=[[NSMenuItem alloc] initWithTitle:row[0] action:NSSelectorFromString(row[1]) keyEquivalent:row[2]];
        item.target=self;[menu addItem:item];
    }
    return menu;
}
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    NSMenu *main=[NSMenu new];NSMenuItem *item=[[NSMenuItem alloc] initWithTitle:@"牛马罗盘测试版" action:nil keyEquivalent:@""];
    item.submenu=[self actions];[main addItem:item];NSApp.mainMenu=main;
    self.status=[NSStatusBar.systemStatusBar statusItemWithLength:NSVariableStatusItemLength];
    self.status.button.title=@"罗盘测试";self.status.menu=[self actions];
    NSURL *appSupport=[[NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask] firstObject];
    self.support=[appSupport URLByAppendingPathComponent:@"牛马罗盘测试版" isDirectory:YES];
    NSError *error;
    if(![NSFileManager.defaultManager createDirectoryAtURL:self.support withIntermediateDirectories:YES attributes:@{NSFilePosixPermissions:@0700} error:&error]){
        [self alert:@"无法创建独立测试目录" detail:error.localizedDescription];[NSApp terminate:nil];return;
    }
    struct stat sb;
    if(lstat(self.support.fileSystemRepresentation,&sb)!=0 || !S_ISDIR(sb.st_mode) || sb.st_uid!=getuid() || (sb.st_mode&0022)){
        [self alert:@"测试数据目录不安全" detail:@"请检查独立测试目录，不得使用符号链接或其他用户可写目录。"];[NSApp terminate:nil];return;
    }
    [self start];
}
- (void)start {
    if(self.server||self.quitting)return;
    self.key=makeKey();if(!self.key){[self alert:@"无法生成登录口令" detail:@"请重启测试版。"];return;}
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
            RCLauncher *s=weakSelf;if(!s||s.server!=weakTask||s.ready||s.quitting)return;
            if(received.length<4096)[received appendData:chunk];
            NSString *line=[[NSString alloc] initWithData:received encoding:NSUTF8StringEncoding];
            if([line containsString:@"NIUMA_READY\n"]){
                s.ready=YES;[received setLength:0];
                [NSApp activateIgnoringOtherApps:YES];
                NSAlert *a=[NSAlert new];a.messageText=@"牛马罗盘测试版已启动";
                a.informativeText=@"测试数据独立保存，与正式版隔离。点击复制口令并打开工作台，在浏览器登录页粘贴即可。";
                [a addButtonWithTitle:@"复制口令并打开"];[a addButtonWithTitle:@"仅打开"];
                if([a runModal]==NSAlertFirstButtonReturn)[s copyKey:nil];
                [s open:nil];
            }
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
            if([details containsString:@"64146"])[s alert:@"测试端口 64146 已被占用" detail:@"请先关闭另一个测试版或测试脚本，再点击菜单栏「罗盘测试 → 打开工作台」。"];
            else [s alert:@"测试工作台已停止" detail:@"可从菜单栏重新打开工作台。不会影响正式版。"];
        });
    };
    NSError *error;
    if(![task launchAndReturnError:&error]){
        reader.readabilityHandler=nil;errReader.readabilityHandler=nil;
        self.server=nil;self.lifetime=nil;
        [self alert:@"无法启动内置运行时" detail:error.localizedDescription];
    }
}
- (void)open:(id)sender {if(self.ready&&self.server.running)[NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:Address]];else if(!self.server)[self start];}
- (void)copyKey:(id)sender {if(self.key){[NSPasteboard.generalPasteboard clearContents];[NSPasteboard.generalPasteboard setString:self.key forType:NSPasteboardTypeString];}}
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
