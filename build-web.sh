set -eu
# A /homologacao é publicada como está, com os perfis de teste (vendedor, cliente e Super Admin).
# O modo de teste é local ao navegador e não usa dados reais.
mkdir -p novo/homologacao && cp homologacao-web/homologacao/* novo/homologacao/ && cp homologacao-web/carregamento.css novo/ && cp homologacao-web/marca/logo/logo-horizontal-*-andando.svg novo/marca/logo/
