GearPass - Bezpieczna wypożyczalnia sprzętu

GearPass to aplikacja chmurowa do rezerwacji i wypożyczania sprzętu (takiego jak aparaty, zestawy VR, konsole i mikrofony) w ramach jednej organizacji.Projekt umożliwia przeglądanie katalogu i dostępności, zarządzanie sprzętem i rezerwacjami oraz obsługę wydań i zwrotów z dokumentacją fotograficzną stanu urządzeń. Obejmuje logowanie, role użytkownika i opiekuna, kontrolę dostępu do danych, jednorazowe kody QR do potwierdzania odbioru oraz historię operacji.

Zespół "Grupa Specjalna"

(Podział ról)

Rola Imię i Nazwisko Numer studenta

PM (Project Manager) Adam Pajer 96736

DevOps Krzysztof Wojtkowiak 94750

Frontend Developer Krzysztof Wojtkowiak 94750

Backend Developer Krzysztof Wojtkowiak 94750 

DBA (Database Admin)Krzysztof Wojtkowiak 94750

## Architektura

[Publiczny GearPass](https://gearpass-projekt-sc.swedencentral.cloudapp.azure.com/) działa w Azure Sweden Central. W `vnet-gearpass` każda warstwa ma własną podsieć i NSG. Caddy na `vm-gearpass-web` obsługuje React, TLS oraz przekierowanie HTTP. Zapytania `/api/*` trafiają do FastAPI na `vm-gearpass-app`, a stan katalogu jest przechowywany w PostgreSQL na `vm-gearpass-data`.

Publiczny adres IP ma warstwa Web. Backend i PostgreSQL używają prywatnych adresów. PostgreSQL dodatkowo ogranicza logowanie do konta aplikacji i prywatnego adresu backendu. Operacje zapisu katalogu wymagają nagłówka `X-GearPass-Key`.

[Demo na App Service F1](https://gearpass-blok08-bcetfjepebbef8hq.swedencentral-01.azurewebsites.net/) działa niezależnie na danych demonstracyjnych. GitHub Actions wdraża tam zmiany z `main`. Wersja na maszynach w VNet jest wdrażana osobno.

![Szkic koncepcyjny architektury](docs/obraz.png)

## Reguły sieciowe (blok 09)

[Szablon sieci w Azure](config/azure/hardening-network.bicep) definiuje `vnet-gearpass` oraz NSG przypisane do trzech podsieci. Reguły w tabeli obowiązują na podsieciach działającego wdrożenia.

| Warstwa / podsieć | Kierunek | Źródło → cel | TCP | Decyzja |
| --- | --- | --- | --- | --- |
| Web · `snet-web` | Inbound | Internet → Web | 80, 443 | Zezwól |
| Web · `snet-web` | Outbound | Web → App | 8000 | Zezwól |
| Web · `snet-web` | Outbound | Web → Internet | 443 | Zezwól na odnowienie TLS |
| App · `snet-app` | Inbound | Web → App | 8000 | Zezwól |
| App · `snet-app` | Inbound | Internet → App | 22, 3389 | Blokuj |
| App · `snet-app` | Outbound | App → Data | 5432 | Zezwól |
| Data · `snet-data` | Inbound | App → Data | 5432 | Zezwól |
| Data · `snet-data` | Inbound | Internet → Data | 3306, 5432 | Blokuj |
| Web, App i Data | Inbound / Outbound | Pozostały ruch inicjowany | Wszystkie | Blokuj |

Tag `Internet` oznacza ruch z publicznego Internetu. Priorytety zezwoleń i blokad szczegółowych to 100 i 110. Reguły blokujące pozostały ruch mają priorytet 4096 i wyprzedzają domyślne reguły NSG. NSG są stanowe, więc odpowiedzi na dozwolone połączenia nie wymagają osobnych reguł.

Caddy pobiera i odnawia certyfikat publicznej domeny. Połączenie HTTP przekierowuje na HTTPS z zachowaniem ścieżki i parametrów. Na maszynach nie ma publicznego SSH ani RDP. Weryfikacja Azure Network Watcher potwierdziła zezwolenia Web → App i App → Data oraz blokady z Internetu.

## Dokumentacja API
| Metoda | Endpoint | Opis |
| :--- | :--- | :--- |
| GET | `/api/equipment` | Pobranie pełnej listy zasobów |
| POST | `/api/equipment` | Utworzenie nowego zasobu z walidacją |

## Monitoring i FinOps (blok 10)

Konfiguracja monitoringu i kontroli kosztów została przygotowana w `config/azure/monitoring` i zweryfikowana w grupie zasobów `rg-gearpass` w usłudze Microsoft Azure.

### Budżet i alerty kosztowe (FinOps)
* **Budżet:** `gearpass-monthly` ustawiony na kwotę **10 EUR miesięcznie** dla grupy zasobów `rg-gearpass` (cykl odnawiany co miesiąc)[cite: 23].
* **Alerty:** Skonfigurowane progi powiadomień e-mail przy **50% (5 EUR)**, **80% (8 EUR)** oraz **100% (10 EUR)** kosztów rzeczywistych, wysyłane do członków zespołu projektowego[cite: 23].
* **Kontrola kredytów:** Bieżące zużycie środków jest monitorowane na bieżąco, aby bezpiecznie zarządzać pulą kredytów aż do finału projektu[cite: 23].

### Endpoint `/health` i sonda gotowości
* **Działanie endpointu:** `GET /health` weryfikuje połączenie z bazą PostgreSQL (m.in. zapytaniem `SELECT 1`)[cite: 23].
* **Kody i statusy odpowiedzi:** Poprawna komunikacja z bazą zwraca kod **HTTP 200** oraz status `UP` (np. `{"status":"UP","database":"UP"}`), natomiast problem z bazą lub konfiguracją zwraca **HTTP 503** i status `DOWN`[cite: 23].
* **Sonda:** Na maszynie warstwy Web (`vm-gearpass-web`) ruch do `/health` przekazywany jest przez Caddy do API, a cykliczna sonda (np. `systemd`) sprawdza gotowość usługi co minutę[cite: 23].

### Logi i monitoring (Log Analytics & Azure Workbook)
* **Zbieranie logów:** Logi aplikacji FastAPI, logi bazy PostgreSQL oraz próbki zasobów są przekazywane do **Azure Log Analytics** (z retencją 30 dni i limitem ingesji 0,05 GB/dobę)[cite: 23].
* **Format logów API:** FastAPI emituje wpisy JSON zawierające m.in. czas obsługi, kod HTTP oraz wzorzec ścieżki (z pominięciem wrażliwych nagłówków, parametrów zapytania i treści żądania)[cite: 23].
* **Dashboard (Azure Workbook):** Skorowidz (np. *GearPass – CPU, RAM i API*) prezentuje zużycie CPU oraz pamięci RAM dla maszyn wirtualnych (`Web`, `App`, `Data`), czasy odpowiedzi API, klasy kodów HTTP oraz podgląd logów z FastAPI i PostgreSQL[cite: 23].

## Instrukcja Uruchomienia Lokalnego
**Backend:** `cd backend` -> `uvicorn main:app --reload`
**Frontend:** `cd frontend` -> `npm install` -> `npm run dev`
