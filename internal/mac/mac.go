// Package mac reads what macOS exposes about the chip, memory and GPU, without sudo.
package mac

import (
	"os/exec"
	"regexp"
	"strconv"
	"strings"
)

// Bandwidth is Apple's published unified-memory bandwidth per chip, in GB/s.
var Bandwidth = map[string]float64{
	"Apple M1": 68, "Apple M1 Pro": 200, "Apple M1 Max": 400, "Apple M1 Ultra": 800,
	"Apple M2": 100, "Apple M2 Pro": 200, "Apple M2 Max": 400, "Apple M2 Ultra": 800,
	"Apple M3": 100, "Apple M3 Pro": 150, "Apple M3 Max": 400, "Apple M3 Ultra": 819,
	"Apple M4": 120, "Apple M4 Pro": 273, "Apple M4 Max": 546,
	"Apple M5": 153, "Apple M5 Pro": 307, "Apple M5 Max": 614,
}

type Static struct {
	Chip         string  `json:"chip"`
	RAMGB        float64 `json:"ramGB"`
	BandwidthGBs float64 `json:"bwGBs"`
	GPULimitGB   float64 `json:"gpuLimitGB"` // how much RAM the GPU may wire
}

type Live struct {
	GPUUtil    float64 `json:"gpuUtil"`    // percent
	MemUsedGB  float64 `json:"memUsedGB"`  // active + wired + compressed
	SwapUsedGB float64 `json:"swapUsedGB"` // swap file in use
}

func out(name string, args ...string) string {
	b, _ := exec.Command(name, args...).Output()
	return strings.TrimSpace(string(b))
}

func ReadStatic() Static {
	s := Static{Chip: out("sysctl", "-n", "machdep.cpu.brand_string")}
	if n, err := strconv.ParseFloat(out("sysctl", "-n", "hw.memsize"), 64); err == nil {
		s.RAMGB = n / (1 << 30) // RAM is sold in GiB
	}
	s.BandwidthGBs = Bandwidth[s.Chip]
	mb, _ := strconv.ParseFloat(out("sysctl", "-n", "iogpu.wired_limit_mb"), 64)
	if mb > 0 {
		s.GPULimitGB = mb * 1024 * 1024 / 1e9
	} else if s.RAMGB > 36 { // macOS defaults: about 3/4 of RAM on big Macs, 2/3 on small ones
		s.GPULimitGB = s.RAMGB * 0.75
	} else {
		s.GPULimitGB = s.RAMGB * 2 / 3
	}
	return s
}

var (
	reGPU  = regexp.MustCompile(`"Device Utilization %"=(\d+)`)
	rePage = regexp.MustCompile(`page size of (\d+) bytes`)
	reSwap = regexp.MustCompile(`used = ([\d.]+)M`)
)

func vmPages(vm, key string) float64 {
	for _, ln := range strings.Split(vm, "\n") {
		if strings.HasPrefix(ln, key) {
			f := strings.Fields(strings.TrimSuffix(strings.TrimSpace(ln), "."))
			n, _ := strconv.ParseFloat(f[len(f)-1], 64)
			return n
		}
	}
	return 0
}

func ReadLive() Live {
	var l Live
	if m := reGPU.FindStringSubmatch(out("ioreg", "-r", "-d", "1", "-c", "IOAccelerator")); m != nil {
		l.GPUUtil, _ = strconv.ParseFloat(m[1], 64)
	}
	vm := out("vm_stat")
	page := 16384.0
	if m := rePage.FindStringSubmatch(vm); m != nil {
		page, _ = strconv.ParseFloat(m[1], 64)
	}
	used := vmPages(vm, "Pages active") + vmPages(vm, "Pages wired down") + vmPages(vm, "Pages occupied by compressor")
	l.MemUsedGB = used * page / 1e9
	if m := reSwap.FindStringSubmatch(out("sysctl", "-n", "vm.swapusage")); m != nil {
		mb, _ := strconv.ParseFloat(m[1], 64)
		l.SwapUsedGB = mb * 1024 * 1024 / 1e9
	}
	return l
}
