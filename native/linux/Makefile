# Linux-only helpers (build: make -C native/linux xcursor hsmem). Build to a temp file and rename: the daemon may spawn them at any moment.
# mouse position over X11/XWayland windows (leaderboard hover); needs libX11
xcursor: xcursor.c
	$(CC) -O2 -s -Wall -o $@.tmp $< -lX11 && mv -f $@.tmp $@
# optional read-only memory reader (rating / lobby tribes); afterwards: sudo setcap cap_sys_ptrace+ep native/linux/hsmem
hsmem: hsmem.c
	$(CC) -O2 -o $@.tmp $< && mv -f $@.tmp $@
