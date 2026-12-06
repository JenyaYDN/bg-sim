// xcursor: prints the mouse position over X11 / XWayland windows, one line "x y screenW screenH" per change.
// Read-only (XQueryPointer only). Used by src/pointer.js for the leaderboard hover (last seen opponent boards).
// Under XWayland the position is current while the pointer is over an X11 window (Hearthstone under Wine).
// Usage: xcursor [interval_ms]   (default 50). Exits when stdout closes or the parent dies.
// Build: cc -O2 -s -o xcursor xcursor.c -lX11
#include <X11/Xlib.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <unistd.h>

int main(int argc, char **argv) {
  int ms = argc > 1 ? atoi(argv[1]) : 50;
  if (ms < 10) ms = 10;
  Display *d = XOpenDisplay(NULL);
  if (!d) { fprintf(stderr, "xcursor: no X display\n"); return 1; }
  Window root = DefaultRootWindow(d);
  int sw = DisplayWidth(d, DefaultScreen(d)), sh = DisplayHeight(d, DefaultScreen(d));
  pid_t parent = getppid();
  int lx = -1, ly = -1;
  struct timespec ts = { ms / 1000, (long)(ms % 1000) * 1000000L };
  for (;;) {
    Window r, c; int x, y, wx, wy; unsigned int mask;
    if (XQueryPointer(d, root, &r, &c, &x, &y, &wx, &wy, &mask) && (x != lx || y != ly)) {
      lx = x; ly = y;
      if (printf("%d %d %d %d\n", x, y, sw, sh) < 0 || fflush(stdout) != 0) return 0;
    }
    if (getppid() != parent) return 0;
    nanosleep(&ts, NULL);
  }
}
