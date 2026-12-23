# Binarios del instalador — `Thiscloud Mod Herdr`

Esta carpeta recibe los instaladores binarios nativos autocontenidos generados con:

```bash
npm run build:release
```

Estructura generada localmente (y publicada como assets en cada GitHub Release):

- `release/linux/thiscloud-mod-herdr-installer-linux-amd64`
- `release/linux/thiscloud-mod-herdr-installer-linux-arm64`
- `release/windows/thiscloud-mod-herdr-installer-windows-amd64.exe`
- `release/mac/thiscloud-mod-herdr-installer-darwin-arm64`
- `release/SHA256SUMS.txt`

> Los binarios compilados se ignoran en Git para no inflar el historial del repositorio y se publican como adjuntos oficiales en GitHub Releases.
