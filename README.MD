Script di scraper per leggere la home di Macchina Zero (https://macchinazero.com) e farla vedere come Recipes di TRMNL

Letto e imparato da qui:
https://help.trmnl.com/en/articles/9510536-private-plugins

Per  la creazione dell'immagine docker
docker build -t trmnl-mz-top .

per il run
docker run -d --name trmnl-mz-top --restart unless-stopped -p 8080:8080 trmnl-mz-top

sulla scheda di TRMNL
https://host/top.json

Il recipes finale è: markup-4-api.liquid