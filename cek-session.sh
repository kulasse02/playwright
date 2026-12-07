cd ~/web/playwright/sessions

for f in *.json; do
    has_cookies=$(jq 'has("cookies")' "$f" 2>/dev/null)
    has_origins=$(jq 'has("origins")' "$f" 2>/dev/null)
    if [ "$has_cookies" != "true" ] && [ "$has_origins" != "true" ]; then
        echo "⚠️  Struktur tidak biasa (bukan format Playwright storageState): $f"
    fi
done
