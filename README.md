# U30 Pro VPN Controller 增强版

[下载 v1.4.0-rc.1](https://github.com/w47403/u30pro-vpn-controller/releases/tag/v1.4.0-rc.1) · [安装与恢复](docs/install.md) · [节点与分流](docs/node-policy.md) · [常见问题](docs/faq.md) · [English](README.en.md)

用中兴 U30 Pro 的圆屏开关 VPN、切换节点，在手机或电脑的 UFI 网页里管理订阅和分流。连上热点的设备共用这套规则。

> **仅限 MU5358 / B23 全新安装。** 需要原厂 Android 15、Magisk 28.1+、已启用高级功能的 UFI-TOOLS。已有上游或自用部署请勿覆盖安装。[核对设备条件](docs/install.md#安装前确认)

## 快速安装

1. 在 U30 Pro 上安装下表中的 **APK 或 ZIP**，完成后重启。设备需能从 GitHub 下载约 22 MB 的 Mihomo 核心。
2. 手机或电脑连上热点，登录 [UFI](http://192.168.0.1:2333/)，在「插件功能」导入 **[U30ProVPN.txt](https://github.com/w47403/u30pro-vpn-controller/releases/download/v1.4.0-rc.1/U30ProVPN.txt)**。
3. 进入「订阅 → 添加订阅」，填入自己的 HTTPS 订阅，添加后点「切换」。等节点出现，再选择节点并开启 VPN。

| 安装入口（二选一） | 操作 |
| --- | --- |
| [Android 安装器 APK](https://github.com/w47403/u30pro-vpn-controller/releases/download/v1.4.0-rc.1/U30ProVPN-1.4.0-rc.1-Installer.apk) | 在 U30 Pro 本机打开，点「安装模块」并授权 root |
| [Magisk 模块 ZIP](https://github.com/w47403/u30pro-vpn-controller/releases/download/v1.4.0-rc.1/U30ProVPN-1.4.0-rc.1-Magisk.zip) | 在 Magisk 的「模块」中选择从本地安装，保留 ZIP 原样 |

两个入口安装同一模块。首次启动 VPN 关闭，订阅为空，定时更新和故障切换默认关闭。候选版已通过构建和模拟安装测试，尚未在空白真机上完整安装。[测试范围](docs/testing.md)

## 日常使用

- **节点**可收藏、置顶、备注，按地区和协议筛选。只测筛选结果时保留当前出口。
- **订阅**最多保存 16 个。刷新时若手选节点消失，会保留原配置。内容未变时跳过重载。
- **分流**默认国内直连，可自定义拦截、走 VPN 和直连列表，查看内核实际匹配顺序。
- **策略**可定时更新当前订阅、仅在同组内切换。网页空闲时不轮询。

[设备准备](docs/setup.md) · [圆屏操作](docs/usage.md) · [网页示意图](docs/assets/desktop-manager.png) · [构建](docs/building.md) · [反馈问题](https://github.com/w47403/u30pro-vpn-controller/issues)

基于 [zj-yzj/u30pro-vpn-controller](https://github.com/zj-yzj/u30pro-vpn-controller)。原创代码和文档采用 [MIT](LICENSE)，依赖与规则数据见[第三方说明](THIRD_PARTY_NOTICES.md)。反馈时请隐去订阅链接和凭据。
