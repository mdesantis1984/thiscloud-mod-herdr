#!/usr/bin/env bash
# Diagnose why the GPU Whisper engine cannot see the NVIDIA GPU.
# Read-only by default. --apply repairs without touching packages, holds or the driver,
# and never reboots:
#   - module present for the running kernel but not loaded: runs `modprobe nvidia`
#     and re-checks (never grub-reboot in that case);
#   - running kernel without a module: sets a one-shot GRUB boot (grub-reboot) to the
#     newest installed kernel that has an NVIDIA module.
# A module is any nvidia.ko* under /lib/modules/<kernel> (stock, DKMS or a local updates dir).
# Exit: 0 ready (or --apply done), 2 module present but not loaded,
#       3 running kernel has no module, 4 no kernel has a module,
#       5 --apply could not determine the root UUID (grub-reboot not run), 64 usage.
# With --apply, exit 0 also means modprobe loaded the driver; exit 2 means modprobe did not.
# Test overrides: GPU_DOCTOR_MODPROBE, GPU_DOCTOR_KERNEL, GPU_DOCTOR_MODULES, GPU_DOCTOR_BOOT, GPU_DOCTOR_PROC,
# GPU_DOCTOR_ETC_DEFAULT, GPU_DOCTOR_CMDLINE, GPU_DOCTOR_ROOT_UUID, GPU_DOCTOR_GRUB_REBOOT.
set -euo pipefail

apply=0
case "${1-}" in
  '') ;;
  --apply) apply=1 ;;
  *) echo 'Uso: gpu-doctor.sh [--apply]' >&2; exit 64 ;;
esac
[ "$#" -le 1 ] || { echo 'Uso: gpu-doctor.sh [--apply]' >&2; exit 64; }

kernel=${GPU_DOCTOR_KERNEL:-$(uname -r)}
modules=${GPU_DOCTOR_MODULES:-/lib/modules}
boot=${GPU_DOCTOR_BOOT:-/boot}
proc=${GPU_DOCTOR_PROC:-/proc/driver/nvidia/version}
etc_default=${GPU_DOCTOR_ETC_DEFAULT:-/etc/default}
cmdline=${GPU_DOCTOR_CMDLINE:-/proc/cmdline}
shopt -s nullglob
grub_files=("$etc_default/grub" "$etc_default"/grub.d/*.cfg)

# A leftover modules dir without its kernel image is not bootable, so it is never a target.
has_module() {
  [ -d "$modules/$1" ] && [ -e "$boot/vmlinuz-$1" ] \
    && [ -n "$(find "$modules/$1" -name 'nvidia.ko*' -print -quit 2>/dev/null)" ]
}

supported=()
for dir in "$modules"/*/; do
  k=$(basename "$dir")
  if has_module "$k"; then supported+=("$k"); fi
done
if [ "${#supported[@]}" -gt 0 ]; then
  mapfile -t supported < <(printf '%s\n' "${supported[@]}" | sort -V)
fi

# Last GRUB_DEFAULT wins, as in grub-mkconfig (grub.d snippets are sourced after /etc/default/grub).
grub_default=
for f in "${grub_files[@]}"; do
  [ -r "$f" ] || continue
  line=$(grep -E '^GRUB_DEFAULT=' "$f" | tail -n 1 || true)
  [ -n "$line" ] && grub_default=${line#GRUB_DEFAULT=}
done
grub_default=${grub_default//\"/}
grub_kernel=
if [[ $grub_default =~ gnulinux-([^>]+)-advanced- ]]; then grub_kernel=${BASH_REMATCH[1]##*>gnulinux-}; fi

yes_no() { if "$@"; then echo 'sí'; else echo 'no'; fi; }
loaded() { [ -e "$proc" ]; }
running_has() { has_module "$kernel"; }

echo "Kernel en uso: $kernel"
echo "Driver NVIDIA cargado: $(yes_no loaded)"
echo "Módulo NVIDIA para el kernel en uso: $(yes_no running_has)"
if [ "${#supported[@]}" -gt 0 ]; then echo "Kernels con módulo NVIDIA: ${supported[*]}"; else echo 'Kernels con módulo NVIDIA: (ninguno)'; fi
echo "GRUB_DEFAULT apunta a: ${grub_kernel:-(sin fijar)}"
if [ -n "$grub_kernel" ] && ! has_module "$grub_kernel"; then
  echo "Aviso: GRUB_DEFAULT apunta a $grub_kernel, que no tiene módulo NVIDIA."
fi

if loaded; then
  echo 'Diagnóstico: GPU lista para el motor Whisper.'
  [ "$apply" -eq 1 ] && echo 'Nada que aplicar.'
  exit 0
fi
if running_has; then
  echo 'Diagnóstico: el módulo NVIDIA existe pero no está cargado.'
  if [ "$apply" -eq 0 ]; then
    echo 'Solución: sudo modprobe nvidia (o reiniciar).'
    exit 2
  fi
  read -ra modprobe_cmd <<< "${GPU_DOCTOR_MODPROBE:-modprobe nvidia}"
  "${modprobe_cmd[@]}" || true
  if loaded; then echo 'Driver NVIDIA cargado con modprobe.'; exit 0; fi
  echo 'modprobe no cargó el driver NVIDIA.'
  exit 2
fi
if [ "${#supported[@]}" -eq 0 ]; then
  echo 'Diagnóstico: ningún kernel instalado tiene módulo NVIDIA; hace falta reinstalar el módulo del driver.'
  exit 4
fi

target=${supported[-1]}
echo 'Diagnóstico: el kernel en uso no tiene módulo NVIDIA; el motor Whisper GPU no puede arrancar.'
if [ "$apply" -eq 0 ]; then
  echo "Solución: reiniciar con $target. En el menú de GRUB no elegir la entrada «Ubuntu» (arranca el kernel más nuevo): dejar correr el timeout o elegir Opciones avanzadas > $target."
  echo 'Para fijar solo el próximo arranque: scripts/gpu-doctor.sh --apply (usa sudo grub-reboot; no cambia el driver ni reinicia).'
  exit 3
fi
# Unprivileged findmnt may print an empty UUID (no read access to the block device);
# the kernel command line carries root=UUID=... and is world-readable.
uuid=${GPU_DOCTOR_ROOT_UUID:-$(findmnt -no UUID / 2>/dev/null || true)}
if [ -z "$uuid" ] && [ -r "$cmdline" ] && [[ $(<"$cmdline") =~ (^|[[:space:]])root=UUID=([0-9a-fA-F-]+) ]]; then
  uuid=${BASH_REMATCH[2]}
fi
if ! [[ $uuid =~ ^[0-9a-fA-F-]+$ ]]; then
  echo 'No se pudo determinar el UUID de la raíz; no se ejecutó grub-reboot.' >&2
  exit 5
fi
read -ra reboot_cmd <<< "${GPU_DOCTOR_GRUB_REBOOT:-sudo grub-reboot}"
"${reboot_cmd[@]}" "gnulinux-advanced-$uuid>gnulinux-$target-advanced-$uuid"
echo "Próximo arranque (una sola vez): $target. Reiniciá para aplicarlo."
