# Mattia’s Records
Sito statico HTML/CSS/JavaScript, senza build, server o database. Il solo archivio è `catalogo.json`, modificato dal pannello con un commit GitHub.

## Pubblicazione
1. Caricare questi file nella root di un repository GitHub pubblico.
2. In Settings → Pages scegliere Deploy from a branch, branch main, cartella /(root). Salvare.
3. Il sito sarà raggiungibile dall’indirizzo indicato da GitHub Pages. L’area gestione è `admin.html`.

## Password dell’area privata
Il pannello usa un token **fine-grained Personal Access Token** GitHub come password. Crearlo dalle impostazioni personali (Developer settings → Personal access tokens → Fine-grained tokens), limitarlo al solo repository della collezione e concedere **Contents: Read and write**. Non inserirlo mai nel sorgente, nel file JSON o nei commit. Inserirlo esclusivamente nel campo password del pannello. Il token è tenuto in memoria temporanea e non è salvato in localStorage. La pagina pubblica non richiede alcuna autenticazione. Il codice della pagina admin è visibile, ma l’API GitHub rifiuta i commit senza un token autorizzato.

## Dati
Il file `catalogo.json` è il catalogo. La wishlist non mostra prezzi: i pulsanti cercano direttamente il titolo su Feltrinelli e Amazon Italia. Le copertine sono riferimenti remoti; se non caricano, appare un disco stilizzato. In presenza di aggiornamenti simultanei, GitHub rifiuta i commit con SHA non più attuale.

## Ricerca album
Nel pannello di gestione, Aggiungi disco apre una ricerca progressiva nel catalogo pubblico iTunes (nessuna chiave richiesta). Selezionando un risultato vengono compilati artista, nome, anno dell’edizione e URL copertina; ogni dato rimane modificabile. L'accesso a GitHub non viene trasmesso al catalogo musicale. Gli album importati includono il riferimento ad Apple Music quando disponibile. Si può comunque inserire tutto a mano.
