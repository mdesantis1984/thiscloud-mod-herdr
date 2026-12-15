#!/usr/bin/env bash
# Read-only NPU memory diagnosis: one line per open intel_vpu DRM client, then the relevant /proc/meminfo counters.
# Only processes of the current user are visible; nothing is changed.
set -u
total=0
seen=" "
while IFS= read -r fd; do
  pid=${fd#/proc/}; pid=${pid%%/*}
  info=/proc/$pid/fdinfo/${fd##*/}
  grep -qs '^drm-driver:[[:space:]]*intel_vpu' "$info" || continue
  client=$(awk '/^drm-client-id:/{print $2}' "$info")
  # Duplicated descriptors share one drm-client-id: count each client once.
  case "$seen" in *" $client "*) continue ;; esac
  seen="$seen$client "
  resident=$(awk '/^drm-resident-/{v=$2; u=$3; if (u=="MiB") v*=1024; s+=v} END{print s+0}' "$info")
  total=$((total + resident))
  cmd=$(tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null | cut -c1-100)
  printf 'pid=%s client=%s resident=%s KiB  %s\n' "$pid" "$client" "$resident" "$cmd"
done < <(find /proc/[0-9]*/fd -maxdepth 1 -lname '/dev/accel/*' 2>/dev/null)
printf 'intel_vpu clients:%s total resident: %s KiB (%s GiB)\n' "$(echo "$seen" | wc -w)" "$total" \
  "$(awk -v k="$total" 'BEGIN{printf "%.2f", k/1048576}')"
grep -E '^(MemAvailable|Unevictable|Shmem):' /proc/meminfo
