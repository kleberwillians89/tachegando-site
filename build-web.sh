set -eu
# Os links do site abrem o app no domínio autorizado para o Google Maps.
for page in novo/*.html; do
  sed -i 's#href="/app/#href="https://app.tachegandoapp.com.br/app/#g' "$page"
done
# /homologacao: versão de teste, com os perfis de teste (vendedor, cliente e Super Admin).
# O modo de teste é local ao navegador e não usa dados reais.
mkdir -p novo/homologacao && cp homologacao-web/homologacao/* novo/homologacao/ && cp homologacao-web/carregamento.css novo/

# /app: o aplicativo de verdade, gerado dos mesmos arquivos, só com conta real (sem perfis de teste e sem selo de teste).
# Quem entra pelo login do site cai aqui, na primeira aba do perfil.
rm -rf novo/app && mkdir -p novo/app && cp homologacao-web/homologacao/* novo/app/
for file in novo/app/*.html novo/app/*.js novo/app/*.css novo/app/*.webmanifest; do
  sed -i 's#/homologacao#/app#g' "$file"
done
sed -i -e 's/ data-demo-access=enabled//' -e 's#<span class="chip-teste[^>]*>[^<]*</span>##g' novo/app/index.html
sed -i 's#<title>Tá Chegando · Teste</title>#<title>Tá Chegando</title>#' novo/app/index.html
rm -f novo/app/design-system.html

# Cada deploy muda o sw.js (código do commit, ou a hora em build local): é assim que o app instalado percebe versão nova.
BUILD="${VERCEL_GIT_COMMIT_SHA:-$(date +%s)}"
BUILD="$(printf %s "$BUILD" | cut -c1-12)"
sed -i "s#__BUILD__#$BUILD#" novo/homologacao/sw.js novo/app/sw.js

# Credenciais públicas do mapa web, restritas por domínio no Google Cloud.
node -e '
  const fs = require("node:fs");
  const config = {
    key: process.env.GOOGLE_MAPS_BROWSER_KEY || "",
    mapId: process.env.GOOGLE_MAPS_MAP_ID || ""
  };
  for (const root of ["novo/app", "novo/homologacao"]) {
    fs.writeFileSync(root + "/google-maps-config.js",
      "window.tachegandoGoogleMaps = " + JSON.stringify(config) + ";\n");
  }
'
