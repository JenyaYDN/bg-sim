CXX ?= g++
CXXFLAGS ?= -O3 -march=native -std=c++20 -Wall -Wextra -pthread
# build to a temp file and rename: the running daemon may spawn bgsim at any moment
bgsim: bgsim.cpp
	$(CXX) $(CXXFLAGS) -o $@.tmp $< && mv -f $@.tmp $@
clean:
	rm -f bgsim bgsim.tmp
# portable static build for sharing (any x86-64 CPU from ~2009 on, no shared libs)
portable: bgsim.cpp
	$(CXX) -O3 -march=x86-64-v2 -mtune=generic -std=c++20 -pthread -static -s -o bgsim.portable $<
# installer: build for the local CPU
bgsim.local: bgsim.cpp
	$(CXX) $(CXXFLAGS) -o $@ $<
# mouse position over X11/XWayland windows (leaderboard hover); needs libX11
xcursor: xcursor.c
	$(CC) -O2 -s -Wall -o $@.tmp $< -lX11 && mv -f $@.tmp $@
