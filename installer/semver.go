package main

import (
	"regexp"
	"strconv"
	"strings"
)

var semverExtractRE = regexp.MustCompile(`v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)`)

type parsedSemver struct {
	major int
	minor int
	patch int
	pre   string
}

func parseHerdrVersion(raw string) string {
	m := semverExtractRE.FindStringSubmatch(strings.TrimSpace(raw))
	if len(m) < 2 {
		return ""
	}
	return m[1]
}

func parseSemverParts(v string) (parsedSemver, bool) {
	clean := strings.TrimPrefix(strings.TrimSpace(v), "v")
	if clean == "" {
		return parsedSemver{}, false
	}
	pre := ""
	if idx := strings.IndexByte(clean, '-'); idx >= 0 {
		pre = clean[idx+1:]
		clean = clean[:idx]
	}
	parts := strings.Split(clean, ".")
	if len(parts) != 3 {
		return parsedSemver{}, false
	}
	maj, err1 := strconv.Atoi(parts[0])
	min, err2 := strconv.Atoi(parts[1])
	pat, err3 := strconv.Atoi(parts[2])
	if err1 != nil || err2 != nil || err3 != nil || maj < 0 || min < 0 || pat < 0 {
		return parsedSemver{}, false
	}
	return parsedSemver{major: maj, minor: min, patch: pat, pre: pre}, true
}

// compareSemver returns -1 if a < b, 0 if a == b, and 1 if a > b.
func compareSemver(a, b string) int {
	pa, okA := parseSemverParts(a)
	pb, okB := parseSemverParts(b)
	if !okA && !okB {
		return strings.Compare(a, b)
	}
	if !okA {
		return -1
	}
	if !okB {
		return 1
	}
	if pa.major != pb.major {
		if pa.major < pb.major {
			return -1
		}
		return 1
	}
	if pa.minor != pb.minor {
		if pa.minor < pb.minor {
			return -1
		}
		return 1
	}
	if pa.patch != pb.patch {
		if pa.patch < pb.patch {
			return -1
		}
		return 1
	}
	if pa.pre == pb.pre {
		return 0
	}
	if pa.pre == "" {
		return 1
	}
	if pb.pre == "" {
		return -1
	}
	return strings.Compare(pa.pre, pb.pre)
}
