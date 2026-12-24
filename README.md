# MROKHELM: ranking graczy

Mały serwer rankingu do gry MROKHELM (Cloudflare Workers i baza D1, wystarcza darmowy plan).

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/mineczek82/mrokhelm/tree/ranking/serwer)

Zapisuje tylko: imię postaci, klasę, poziom, najgłębsze piętro, liczbę bossów, medali i serc domu oraz czas wpisu. Nie zapisuje adresów IP, e-maili ani haseł. Każdy wynik jest podpisany kluczem gracza, więc nikt nie zmieni cudzego.
