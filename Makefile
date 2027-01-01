VERSION ?= dev
build:
	go build -ldflags "-s -w -X main.version=$(VERSION)" -o bin/tokencity ./cmd/tokencity
run: build
	./bin/tokencity
# copy the city into the GitHub Pages site; with no server it plays a replay of a measured run
pages:
	rm -rf docs/city && cp -R web/static docs/city
.PHONY: build run pages
