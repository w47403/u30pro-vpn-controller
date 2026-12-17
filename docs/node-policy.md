# 设备端节点策略

适用于已经安装 1.3.0、可正常使用 webctl 和 Mihomo 的 U30 Pro。这个可选组件单独构建和部署，不随上游安装包自动安装。配置和订阅都留在设备上。

## 使用

在 UFI 登录后打开 VPN 面板的“自动策略”。设置更新小时数（0 关闭，最多 168）、节点分组和屏蔽词。每行一个组，例如

```text
日本 = 日本, 🇯🇵
新加坡 = 新加坡, 🇸🇬
```

名称按不区分大小写的字面子串匹配，第一组优先。屏蔽词用逗号分隔。保存后，在“节点”页筛选并手选组内节点。右上角刷新读取状态，“全部测速”会发起实际联网检测。

- 每轮检查完成后等一分钟。连续两次明确失败才切换。控制器通信异常不算节点失败。每轮最多测三个同组备选，轮流检查，通过后才保存选择。整组不可用时保留原选择。
- 屏蔽词用于网页默认列表和自动切换。组内当前节点被屏蔽时直接寻找替代。原版圆屏、手动更新及 Mihomo Auto 仍沿用原有逻辑。选择 Auto 或未分组节点暂停自动切换。
- 定时更新按最近成功更新时间计算，使用设备已保存的订阅。失败后至少等 30 分钟再试。若更新会让受管节点消失、跨组或被屏蔽，拒绝本轮更新以保留原配置。此时可先手选同组仍可用的其他节点。关闭 VPN 后停止探测，定时更新仍可在后台执行。
- 设备端只保留最近一次切换、更新或错误摘要，位于运行目录的 web/watch-last。没有事件时该文件不存在。订阅更新复用原有事务和回滚，探测期间不占用管理锁。

## 构建和部署

在仓库根目录执行

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run test:preview
cd web-manager
go test ./internal/manager ./internal/subscription
GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o ../build/vpnwatch ./cmd/vpnwatch
```

首次安装时，把 build/vpnwatch 放入设备 /data/adb/u30pro-vpn/vpnwatch，把 web-manager/device/vpnwatch.sh 放入 /data/adb/service.d/u30-vpnwatch.sh。两者须由 root 所有，权限 0700。通过 UFI 插件功能替换同名插件，使用 build/web-ui/U30ProVPN.txt。以 root 运行以下命令启动并检查，未配置时默认关闭定时任务。

```sh
sh /data/adb/service.d/u30-vpnwatch.sh
pidof vpnwatch
/data/adb/u30pro-vpn/vpnwatch show
```

卸载扩展时，先在自动策略中关闭切换并把间隔设为 0，再移走上述 service.d 脚本并重启。确认进程退出后可移走 vpnwatch，恢复原版网页插件。无需删除订阅或管理密钥。

## 网关启动排查

若节点列表正常但服务未运行，先检查 control.sh status、log/supervisor.log 和配置校验。修改分流配置需要同步重新构建启动脚本及安装清单。配置能通过 Mihomo 语法检查，仍可能无法通过网关的 SHA-256 校验。遇到 CHECK_REQUIRED 时应先确认进程和网络对象的归属，避免直接删除锁或清空系统路由。
