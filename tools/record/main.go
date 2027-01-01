// record captures the city demo in a hidden Chrome and writes numbered PNG frames.
// Usage: go run . -url https://sdeavinash.github.io/tokencity/city/ -out /tmp/frames -secs 18
// Then: ffmpeg (see ../../Makefile target "gif").
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	"github.com/chromedp/chromedp"
)

func main() {
	url := flag.String("url", "https://sdeavinash.github.io/tokencity/city/", "page to record")
	out := flag.String("out", "frames", "folder for PNG frames")
	secs := flag.Float64("secs", 18, "seconds to record")
	fps := flag.Float64("fps", 12, "target frames per second")
	w := flag.Int("w", 1280, "width")
	h := flag.Int("h", 720, "height")
	flag.Parse()
	os.MkdirAll(*out, 0o755)

	opts := append(chromedp.DefaultExecAllocatorOptions[:],
		chromedp.ExecPath("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
		chromedp.WindowSize(*w, *h),
		chromedp.Flag("use-angle", "swiftshader"),
		chromedp.Flag("enable-unsafe-swiftshader", true),
		chromedp.Flag("ignore-gpu-blocklist", true),
	)
	actx, cancel := chromedp.NewExecAllocator(context.Background(), opts...)
	defer cancel()
	ctx, cancel := chromedp.NewContext(actx)
	defer cancel()
	ctx, cancel = context.WithTimeout(ctx, time.Duration(*secs+60)*time.Second)
	defer cancel()

	if err := chromedp.Do(ctx, chromedp.EmulateViewport(int64(*w), int64(*h)), chromedp.Navigate(*url), chromedp.Sleep(2*time.Second)); err != nil {
		log.Fatal(err)
	}
	// a quick health check of the page before recording
	state, err := chromedp.Run(ctx, chromedp.Evaluate[string](`JSON.stringify({webgl: !!document.createElement('canvas').getContext('webgl2'), mac: document.getElementById('mac')?.textContent, phase: document.getElementById('phase')?.textContent, demo: !document.getElementById('demo')?.hidden})`))
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println("page:", state)
	start, n := time.Now(), 0
	step := time.Duration(float64(time.Second) / *fps)
	for time.Since(start).Seconds() < *secs {
		t0 := time.Now()
		buf, err := chromedp.Run(ctx, chromedp.CaptureScreenshot())
		if err != nil {
			log.Fatal(err)
		}
		os.WriteFile(filepath.Join(*out, fmt.Sprintf("f%04d.png", n)), buf, 0o644)
		n++
		if d := step - time.Since(t0); d > 0 {
			time.Sleep(d)
		}
	}
	el := time.Since(start).Seconds()
	fmt.Printf("%d frames in %.1fs (%.1f fps)\n", n, el, float64(n)/el)
}
