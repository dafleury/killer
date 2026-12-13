# Killer

Jeu du Killer pour autant de soirées que voulu : chaque partie est créée, jouée, puis archivée. Site statique (GitHub Pages) + Supabase.

- `index.html` : page joueur (inscription, cible, mission, élimination, accusation). `?borne=1` pour un téléphone partagé.
- `admin.html` : organisateur (joueurs, missions, lancement, arbitrage, départs). Ne montre jamais la boucle.
- `tele.html` : écran télé (survivants, fil, QR d'inscription, classement à la fin).
- `carte.html?nom=X` : carte papier pour un joueur sans téléphone.
- Ajouter `?test=1` à n'importe quelle page pour la partie de test (faux joueurs, code 0000).
- `killer.sql` : tables `killer_*` fermées et fonctions RPC (à exécuter une fois dans Supabase).
