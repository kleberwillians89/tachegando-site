set -eu
mkdir -p novo/homologacao && cp homologacao-web/homologacao/* novo/homologacao/ && sed -e 's/data-demo-access=enabled/data-demo-access=disabled/' -e '/id="demoProfiles"/,/<[/]div>/d' homologacao-web/homologacao/index.html > novo/homologacao/index.html && cp homologacao-web/carregamento.css novo/ && cp homologacao-web/marca/logo/logo-horizontal-*-andando.svg novo/marca/logo/
