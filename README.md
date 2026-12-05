# GearPass – katalog sprzętu do wypożyczenia

[![GearPass CI](https://github.com/Krzysiek761/GearPass/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Krzysiek761/GearPass/actions/workflows/ci.yml) · [Otwórz GearPass w Azure](https://gearpass-projekt-sc.swedencentral.cloudapp.azure.com/) · [Wydanie v1.0.0-rc1](https://github.com/Krzysiek761/GearPass/releases/tag/v1.0.0-rc1)

Załóż własne konto na stronie GearPass, wybierz dostępny sprzęt i wskaż termin zwrotu. W widoku **Moje wypożyczenia** sprawdzisz termin, zwrócisz sprzęt i zobaczysz historię po ponownym zalogowaniu. Do rejestracji wystarczą login i hasło. Wypożyczenia zapisują się we wspólnej bazie PostgreSQL.

**Panel opiekuna** wymaga klucza do zarządzania wspólnym katalogiem i przeglądania aktywnych wypożyczeń z nazwami użytkowników. **Demo w przeglądarce** pozwala przećwiczyć dodawanie, edycję, wypożyczanie, zwrot oraz usuwanie przykładowego sprzętu. Zmiany w tym trybie zapisują się tylko w tej przeglądarce.

## Zespół i technologie

| Autor | Rola w zespole „Grupa Specjalna” |
| --- | --- |
| Adam Pajer (96736) | Project Manager – koordynacja prac zespołu i zakresu projektu |
| Krzysztof Wojtkowiak (94750) | Frontend, backend, administracja PostgreSQL i DevOps – katalog, API, wdrożenie i CI/CD |

**Frontend:** React, TypeScript i Vite. **Backend:** Python 3.12, FastAPI, Pydantic i Uvicorn. **Dane:** PostgreSQL i psycopg2. **Chmura i dostarczanie:** Microsoft Azure, Caddy, GitHub Actions. Gałąź `main` zasila pokazowy App Service. Wydanie `v1.0.0-rc1` obejmuje również monitoring i poprawki katalogu z bloków 10–12.

## Architektura wdrożenia w Azure

Wdrożenie z trwałym katalogiem wykorzystuje trzy maszyny w regionie Sweden Central. Publiczny adres IP ma maszyna Web. Caddy kończy połączenie TLS, udostępnia pliki aplikacji React i przekazuje żądania API do prywatnego backendu. Każda podsieć ma własną grupę zabezpieczeń sieciowych (NSG).

```mermaid
flowchart TB
    client["Przeglądarka"]
    subgraph vnet["Azure Sweden Central · vnet-gearpass"]
        web["snet-web · Caddy i React"]
        app["snet-app · FastAPI"]
        data[("snet-data · PostgreSQL")]
        web -->|HTTP 8000| app
        app -->|TCP 5432| data
    end
    client -->|HTTPS 443| web
    web -.->|Azure Monitor Agent| logs["Log Analytics"]
    logs -.-> book["Azure Workbook"]
```

Port 80 służy do przekierowania na HTTPS. Na maszynie Web kolektor odbiera przez TCP 5514 telemetrię z maszyn App i Data. Azure Monitor Agent wysyła dane do Log Analytics. Workbook prezentuje m.in. obciążenie CPU i RAM, czasy obsługi żądań i kody HTTP. [Reguły sieci](config/azure/hardening-network.bicep) i [konfiguracja monitoringu wersji RC1](https://github.com/Krzysiek761/GearPass/tree/v1.0.0-rc1/config/azure/monitoring).

Osobny [pokazowy App Service F1](https://gearpass-blok08-bcetfjepebbef8hq.swedencentral-01.azurewebsites.net/) udostępnia frontend i API pod jedną domeną, na danych demonstracyjnych. GitHub Actions publikuje tam zweryfikowany pakiet z `main`. Wdrożenie na trzech maszynach ma odrębny cykl publikacji.

## REST API

| Metoda | Ścieżka | Dane wejściowe | Dostęp z PostgreSQL | Wynik | Błędy HTTP |
|---|---|---|---|---|---|
| GET | `/health` | — | Publiczny | **200** – API i baza gotowe | 503 |
| GET | `/api/health` | — | Publiczny | **200** – stan API i identyfikator kompilacji | 503 |
| GET | `/api/equipment` | — | Publiczny | **200** – lista sprzętu | 503 |
| POST | `/api/equipment` | Obiekt sprzętu (JSON) | Klucz zapisu | **201** – utworzony wpis w `data` | 400, 403, 422, 503 |
| PUT | `/api/equipment/{item_id}` | ID i obiekt sprzętu (JSON) | Klucz zapisu | **200** – ID i zmieniony wpis w `updated_data` | 403, 404, 409, 422, 503 |
| DELETE | `/api/equipment/{item_id}` | ID w ścieżce | Klucz zapisu | **200** – potwierdzenie usunięcia | 403, 404, 409, 422, 503 |

| Operacja na koncie lub wypożyczeniu | Metoda i ścieżka | Dostęp |
| --- | --- | --- |
| Założenie konta i rozpoczęcie sesji | `POST /api/auth/register` z polami `username`, `password` | Publiczny |
| Logowanie, odczyt sesji, wylogowanie | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout` | Sesja w ciasteczku HTTPS |
| Wypożyczenie sprzętu do podanej daty | `POST /api/loans` z polami `equipment_id`, `due_date` (RRRR-MM-DD) | Zalogowany użytkownik |
| Moje aktywne wypożyczenia i historia | `GET /api/loans/me` | Zalogowany użytkownik |
| Zwrot | `POST /api/loans/{id}/return` | Właściciel wypożyczenia |
| Wszystkie aktywne wypożyczenia | `GET /api/loans/overview` | Klucz opiekuna |

Termin może przypadać najwcześniej dzisiaj według czasu polskiego. API zwraca **409**, gdy sprzęt jest już zajęty. Zwrot zwalnia egzemplarz dla innych użytkowników. Opiekun może usunąć sprzęt po zwrocie, a jego nazwa pozostaje w historii.

**Parametry.** `item_id` jest liczbą całkowitą. POST i PUT przyjmują `Content-Type: application/json`, np. `{"name":"Kamera Sony","category":"Foto"}`. Pola tekstowe `name` i `category` są wymagane. Pominięcie `status` ustawia `Dostępny`, również przy PUT.

API usuwa początkowe i końcowe białe znaki w polach sprzętu, po czym dopuszcza 2–120 znaków dla `name` i 1–80 dla `category` i `status`.

**Autoryzacja i błędy.** Przy włączonym PostgreSQL klient przesyła klucz w nagłówku `X-GearPass-Key` dla POST, PUT i DELETE. **403** oznacza brak lub błędny klucz, **404** – nieznane ID, **422** – nieprawidłowe dane lub format ID, a **503** – niedostępność bazy. POST zwraca **400** dla zarezerwowanej nazwy testowej `error`.

**Tryb demonstracyjny.** Po uruchomieniu bez `GEARPASS_DB_DSN` API katalogu zwraca przykładowy wpis. Żądania zapisu nie wymagają klucza i nie utrwalają zmian. W tym trybie `/api/health` zwraca 200, a sonda `/health` zwraca 503 z `database: NOT_CONFIGURED`. Funkcje kont i trwałych wypożyczeń wymagają PostgreSQL.

## Szybki start lokalny

Wymagania dla macOS i Linux obejmują Git, Bash, Python 3.12 z `venv` oraz Node.js 24 z npm. Przy pierwszym uruchomieniu instalator pobiera zależności z internetu.

```bash
git clone https://github.com/Krzysiek761/GearPass.git
cd GearPass
cp .env.example .env
bash scripts/start-local.sh
```

Otwórz [lokalny katalog](http://127.0.0.1:8000/) lub [Swagger UI](http://127.0.0.1:8000/docs). W drugim terminalu polecenie `curl -fsS http://127.0.0.1:8000/api/health` powinno zwrócić `{"status":"ok","commit":"local"}`. [Skrypt startowy](scripts/start-local.sh) tworzy środowisko `.venv`, instaluje zależności, kompiluje frontend, wczytuje `.env` i uruchamia FastAPI. Zatrzymaj go przez Ctrl+C.

**Live URL:** [katalog z PostgreSQL w Azure](https://gearpass-projekt-sc.swedencentral.cloudapp.azure.com/) · [stan API](https://gearpass-projekt-sc.swedencentral.cloudapp.azure.com/api/health) · [demo na App Service F1](https://gearpass-blok08-bcetfjepebbef8hq.swedencentral-01.azurewebsites.net/).

### Konfiguracja zapisu

Przy pustych wartościach w [`.env.example`](.env.example) interfejs wyświetla dane przykładowe. Aby włączyć trwały zapis, przygotuj bazę PostgreSQL z tabelą `equipment` według [schematu](https://github.com/Krzysiek761/GearPass/blob/v1.0.0-rc1/tests/integration/schema.sql). Następnie zastosuj [schemat kont](backend/schema.sql) i [schemat wypożyczeń](backend/loans.sql) w tej kolejności. Na istniejącej bazie zachowaj tabelę `equipment` i wykonaj tylko te dwie migracje. Rola aplikacji potrzebuje uprawnień do operacji na odpowiednich tabelach i używania sekwencji identyfikatorów. W lokalnym `.env` ustaw `GEARPASS_DB_DSN` i własny losowy `GEARPASS_WRITE_KEY`. Uruchom skrypt ponownie. Pole `storage` o wartości `postgresql` w `/api/health` potwierdza połączenie. Klucz podajesz w panelu opiekuna lub nagłówku `X-GearPass-Key`.

## CI/CD i utrzymanie

[GearPass CI](.github/workflows/ci.yml) uruchamia Gitleaks, audyt zależności, lint i kompilację frontendu oraz testy backendu. Następnie [workflow wdrożeniowy](.github/workflows/deploy.yml) uruchamia spakowaną aplikację i sprawdza ją przez HTTP. Po scaleniu do `main` publikuje paczkę na App Service i weryfikuje identyfikator wdrożonego commitu. [Test szybkiego startu](.github/workflows/quick-start.yml) uruchamia instrukcję z README na czystym środowisku dla zmian w pull requestach.

[Reguły sieciowe](https://github.com/Krzysiek761/GearPass/blob/v1.0.0-rc1/README.md#reguły-sieciowe-blok-09) · [Monitoring i FinOps](https://github.com/Krzysiek761/GearPass/tree/v1.0.0-rc1/config/azure/monitoring) · [Testy integracyjne i E2E](https://github.com/Krzysiek761/GearPass/tree/v1.0.0-rc1/tests/integration) · [Zasady wydania RC1](https://github.com/Krzysiek761/GearPass/blob/v1.0.0-rc1/docs/release-1.0.0.md).
