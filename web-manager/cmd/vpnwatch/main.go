//go:build linux || darwin

package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"syscall"
	"time"

	"u30pro/webmanager/internal/manager"
)

func run() error {
	m := manager.New()
	if os.Geteuid() != 0 || len(os.Args) < 2 {
		return fmt.Errorf("invalid_request")
	}
	switch os.Args[1] {
	case "show":
		p, e := m.Policy()
		if e != nil {
			return e
		}
		return json.NewEncoder(os.Stdout).Encode(p)
	case "save":
		if len(os.Args) != 3 || len(os.Args[2]) > 22000 {
			return fmt.Errorf("invalid_request")
		}
		b, e := base64.RawURLEncoding.DecodeString(os.Args[2])
		var p manager.Policy
		if e != nil || json.Unmarshal(b, &p) != nil {
			return fmt.Errorf("invalid_request")
		}
		if e = m.SavePolicy(p); e != nil {
			return e
		}
		fmt.Println("OK")
		return nil
	case "run", "once":
		lock, e := os.OpenFile(manager.BasePath+"/web/watch.lock", os.O_CREATE|os.O_RDWR, 0600)
		if e != nil {
			return e
		}
		defer lock.Close()
		if e = syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); e != nil {
			return e
		}
		var w manager.Watch
		for {
			if _, err := os.Stat(manager.BasePath + "/web/state.json"); err != nil {
				return err
			}
			result, err := m.Tick(&w)
			if os.Args[1] == "once" {
				if err == nil {
					fmt.Println(result)
				}
				return err
			}
			if err != nil {
				result = manager.ErrorCode(err)
			}
			if result != "checked" && result != "idle" {
				_ = os.WriteFile(manager.BasePath+"/web/watch-last", []byte(time.Now().UTC().Format(time.RFC3339)+" "+result+"\n"), 0600)
			}
			time.Sleep(time.Minute)
		}
	}
	return fmt.Errorf("invalid_request")
}
func main() {
	if err := run(); err != nil {
		fmt.Println(manager.ErrorCode(err))
		os.Exit(1)
	}
}
