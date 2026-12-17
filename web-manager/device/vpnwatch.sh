#!/system/bin/sh
# Optional Magisk service.d companion. Do not launch before Android and the module are ready.
set -eu
umask 077
base=/data/adb/u30pro-vpn
module=/data/adb/modules/codex_u30pro_vpn
for attempt in $(seq 1 120); do
    [ -d "$module" ] && [ ! -e "$module/disable" ] && [ ! -e "$module/remove" ] || exit 0
    if [ "$(getprop sys.boot_completed)" = 1 ] && [ -x "$base/vpnwatch" ] && [ -f "$base/web/state.json" ]; then
        /system/bin/nohup /system/bin/setsid "$base/vpnwatch" run </dev/null >/dev/null 2>&1 &
        exit 0
    fi
    sleep 5
done
exit 1
