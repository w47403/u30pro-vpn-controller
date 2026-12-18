#!/system/bin/sh
MODDIR=${0%/*}
"$MODDIR/u30setup" boot --module "$MODDIR" || exit 1
# The installer has verified the runtime and restored the saved VPN state.
# vpnwatch holds its own exclusive lock. No extra service.d hook is needed.
[ ! -e "$MODDIR/disable" ] && [ ! -e "$MODDIR/remove" ] || exit 0
umask 077
/system/bin/nohup /system/bin/setsid /data/adb/u30pro-vpn/vpnwatch run </dev/null >/dev/null 2>&1 &
