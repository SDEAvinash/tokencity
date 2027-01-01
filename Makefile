VERSION ?= dev
build:
	go build -ldflags "-s -w -X main.version=$(VERSION)" -o bin/tokencity ./cmd/tokencity
run: build
	./bin/tokencity
# copy the city into the GitHub Pages site; with no server it plays a replay of a measured run
pages:
	rm -rf docs/city && cp -R web/static docs/city
# re-record docs/media/demo.gif from the demo (needs Google Chrome and ffmpeg)
gif: pages
	cd web/static && (python3 -m http.server 8765 >/dev/null 2>&1 & echo $$! > /tmp/tc-http.pid)
	rm -rf /tmp/tc-frames && cd tools/record && go run . -url "http://127.0.0.1:8765/?timescale=0.25" -out /tmp/tc-frames -secs 64 -fps 8 -w 1100 -h 620
	kill `cat /tmp/tc-http.pid`
	ffmpeg -y -loglevel error -framerate 19.7 -i /tmp/tc-frames/f%04d.png -vf "fps=15,scale=880:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" docs/media/demo.gif
.PHONY: build run pages gif
