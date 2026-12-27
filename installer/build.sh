#!/bin/sh
# 交叉编译三个平台的成品。Windows 双击用 exe，Linux / macOS 用无扩展名的同名文件（chmod +x）。
set -e
cd "$(dirname "$0")"
OUT=../dist
mkdir -p "$OUT"
LDFLAGS="-s -w"

GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "$LDFLAGS -H windowsgui" -o "$OUT/CaihongCityWebSetup-windows-amd64.exe" .
GOOS=linux   GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "$LDFLAGS" -o "$OUT/CaihongCityWebSetup-linux-amd64" .
GOOS=darwin  GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -ldflags "$LDFLAGS" -o "$OUT/CaihongCityWebSetup-darwin-arm64" .
GOOS=darwin  GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "$LDFLAGS" -o "$OUT/CaihongCityWebSetup-darwin-amd64" .

chmod +x "$OUT"/CaihongCityWebSetup-linux-amd64 "$OUT"/CaihongCityWebSetup-darwin-*
ls -lh "$OUT"
