# U30 Pro VPN Controller · Enhanced

[Download v1.4.0-rc.1](https://github.com/w47403/u30pro-vpn-controller/releases/tag/v1.4.0-rc.1) · [Installation and recovery](docs/install.en.md) · [FAQ](docs/faq.en.md) · [中文](README.md)

Control VPN and select nodes on the ZTE U30 Pro round screen. Manage subscriptions, routing and optional failover from a phone or computer using UFI. Hotspot clients share the gateway.

> **Fresh installs only on MU5358 B23.** Check [compatibility](docs/install.en.md#before-installation) first. You need stock Android 15, Magisk 28.1+ and UFI-TOOLS with advanced features enabled. Do not install over an existing deployment.

## Quick start

1. On the U30 Pro, open the [Android installer](https://github.com/w47403/u30pro-vpn-controller/releases/download/v1.4.0-rc.1/U30ProVPN-1.4.0-rc.1-Installer.apk) and grant root, or install the [module ZIP](https://github.com/w47403/u30pro-vpn-controller/releases/download/v1.4.0-rc.1/U30ProVPN-1.4.0-rc.1-Magisk.zip) in Magisk. Both install the same module. Allow about 22 MB for the Mihomo download from GitHub, then reboot.
2. Connect to the hotspot, sign in to [UFI](http://192.168.0.1:2333/) and import [U30ProVPN.txt](https://github.com/w47403/u30pro-vpn-controller/releases/download/v1.4.0-rc.1/U30ProVPN.txt) under Plugins.
3. Open 订阅 → 添加订阅, add your HTTPS subscription and select 切换 to load it. Pick a node and turn VPN on.

The gateway starts with VPN off, no subscription and no scheduled activity. This release candidate has passed host and simulated installation tests. A full clean-device installation remains unverified. See [test coverage](docs/testing.en.md).

## Features

- Pin nodes, search notes and test only filtered results without changing the selection.
- Keep up to 16 subscriptions. Refresh preserves the previous configuration if a manually chosen node disappears.
- Inspect live rule order and edit routing exceptions. Mainland China destinations use direct routing by default.
- Schedule updates and opt into failover within a group. The idle web panel does not poll.

[Preparation](docs/setup.en.md) · [Usage](docs/usage.en.md) · [Building](docs/building.en.md) · [Issues](https://github.com/w47403/u30pro-vpn-controller/issues)

Based on [zj-yzj/u30pro-vpn-controller](https://github.com/zj-yzj/u30pro-vpn-controller). [MIT](LICENSE) covers original code and documentation. See [third-party notices](THIRD_PARTY_NOTICES.md) for dependencies and rule data. Remove credentials and subscription URLs from reports.
