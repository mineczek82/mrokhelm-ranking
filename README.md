# MROKHELM: ranking graczy

Mały serwer rankingu do gry MROKHELM (Cloudflare Workers i baza D1, wystarcza darmowy plan).

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/mineczek82/mrokhelm/tree/ranking/serwer)

Zapisuje tylko: imię postaci, klasę, poziom, najgłębsze piętro, liczbę bossów, medali i serc domu oraz czas wpisu. Nie zapisuje adresów IP, e-maili ani haseł. Każdy wynik jest podpisany kluczem gracza, więc nikt nie zmieni cudzego.

Przekazuje też połączenia między graczami (lista graczy, Przystań, a we wspólnej grze zapas, gdy nie da się połączyć wprost). Tych rozmów nie zapisuje. Po nowym starcie (sezon 2) dawne wyniki leżą w osobnej tabeli `stare_wyniki`, której nikt nie widzi w grze.

Zapis gry w chmurze (`/z`) trzyma zaszyfrowany zapis gracza: serwer nie zna ani kodu, ani treści, a gracz może go w każdej chwili usunąć w grze. Kody premium (`/k`) tworzy autor na stronie `/k`, dostępnej dopiero po ustawieniu tajnej zmiennej `HASLO_PANELU` (co najmniej 12 znaków). Przy kodzie zapisany jest identyfikator gracza, który go użył, i data. Danych o płatnościach tu nie ma.
