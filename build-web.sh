set -eu
mkdir -p novo/app && cp homologacao-web/app/* novo/app/ && sed -e 's/data-demo-access=enabled/data-demo-access=disabled/' -e '/id="demoProfiles"/,/<[/]div>/d' homologacao-web/app/index.html > novo/app/index.html && cp homologacao-web/carregamento.css novo/ && cp homologacao-web/marca/logo/logo-horizontal-*-andando.svg novo/marca/logo/
