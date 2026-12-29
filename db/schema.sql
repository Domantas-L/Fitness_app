CREATE TABLE IF NOT EXISTS Vartotojai(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    Vardas VARCHAR(100) NOT NULL,
    El_pastas VARCHAR(255) NOT NULL UNIQUE,
    Slaptazodis_hash VARCHAR(60) NOT NULL,
    Avataras VARCHAR(255),
    Aprasymas TEXT,
    Taskai_is_viso INTEGER NOT NULL DEFAULT 0,
    Lygis INTEGER NOT NULL DEFAULT 1,
    Ar_Administratorius BOOLEAN NOT NULL DEFAULT 0 CHECK (Ar_Administratorius IN (0,1)),
    Sukurta DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS Grupes(
    id INTEGER PRIMARY KEY,
    Savininko_ID INTEGER NOT NULL,
    Pavadinimas VARCHAR(100) NOT NULL,
    Aprasymas TEXT,
    Kvietimo_kodas VARCHAR(12) NOT NULL UNIQUE,
    Sukurta DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (Savininko_ID) REFERENCES Vartotojai(id)
);

CREATE TABLE IF NOT EXISTS Grupiu_nariai(
    id INTEGER PRIMARY KEY,
    Grupes_ID INTEGER NOT NULL,
    Vartotojo_ID INTEGER NOT NULL,
    Role VARCHAR(20) NOT NULL DEFAULT 'Narys' CHECK (Role IN ('Narys','Administratorius')),
    Prisijunge DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (Grupes_ID, Vartotojo_ID),
    FOREIGN KEY (Grupes_ID) REFERENCES Grupes(id) ON DELETE CASCADE,
    FOREIGN KEY (Vartotojo_ID) REFERENCES Vartotojai(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Issukiai(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    Grupes_ID INTEGER,
    Kurejo_ID INTEGER NOT NULL,
    Pavadinimas VARCHAR(100) NOT NULL,
    Aprasymas TEXT,
    Veiklos_tipas VARCHAR(50) NOT NULL,
    Tikslo_kiekis REAL NOT NULL CHECK (Tikslo_kiekis > 0),
    Vienetas VARCHAR(20) NOT NULL,
    Pradzios_data DATE NOT NULL,
    Pabaigos_data DATE NOT NULL,
    Tasku_verte INTEGER NOT NULL DEFAULT 0,
    Sukurta DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (Pabaigos_data >= Pradzios_data),
    FOREIGN KEY (Grupes_ID) REFERENCES Grupes(id) ON DELETE CASCADE,
    FOREIGN KEY (Kurejo_ID) REFERENCES Vartotojai(id)
);

CREATE TABLE IF NOT EXISTS Issukiu_dalyviai(
    id INTEGER PRIMARY KEY,
    Issukio_ID INTEGER NOT NULL,
    Vartotojo_ID INTEGER NOT NULL,
    Prisijunge DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    Ivykdymo_data DATE,
    UNIQUE (Issukio_ID, Vartotojo_ID),
    FOREIGN KEY (Issukio_ID) REFERENCES Issukiai(id) ON DELETE CASCADE,
    FOREIGN KEY (Vartotojo_ID) REFERENCES Vartotojai(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Progreso_irasai(
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    Issukio_ID INTEGER NOT NULL,
    Vartotojo_ID INTEGER NOT NULL,
    Kiekis REAL NOT NULL CHECK (Kiekis > 0),
    Veiklos_data DATE NOT NULL,
    Komentaras VARCHAR(255),
    Nuotrauka VARCHAR(255),
    Sukurta DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (Issukio_ID) REFERENCES Issukiai(id) ON DELETE CASCADE,
    FOREIGN KEY (Vartotojo_ID) REFERENCES Vartotojai(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Irasu_patvirtinimai(
    id INTEGER PRIMARY KEY,
    Iraso_ID INTEGER NOT NULL,
    Vartotojo_ID INTEGER NOT NULL,
    Patvirtinta BOOLEAN NOT NULL DEFAULT 1 CHECK (Patvirtinta IN (0,1)),
    Sukurta DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (Iraso_ID, Vartotojo_ID),
    FOREIGN KEY (Iraso_ID) REFERENCES Progreso_irasai(id) ON DELETE CASCADE,
    FOREIGN KEY (Vartotojo_ID) REFERENCES Vartotojai(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Tasku_irasai(
    id INTEGER PRIMARY KEY,
    Vartotojo_ID INTEGER NOT NULL,
    Taskai INTEGER NOT NULL,
    Priezastis VARCHAR(255),
    Susijes_tipas VARCHAR(30),
    Susijes_ID INTEGER,
    Sukurta DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (Vartotojo_ID) REFERENCES Vartotojai(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Sesijos(
    id VARCHAR(64) PRIMARY KEY,
    Vartotojo_ID INTEGER,
    Duomenys TEXT NOT NULL,
    Galioja_iki INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sesijos_vartotojas ON Sesijos (Vartotojo_ID);
CREATE INDEX IF NOT EXISTS idx_sesijos_galioja ON Sesijos (Galioja_iki);
CREATE INDEX IF NOT EXISTS idx_nariai_vartotojas ON Grupiu_nariai (Vartotojo_ID);
CREATE INDEX IF NOT EXISTS idx_issukiai_grupe ON Issukiai (Grupes_ID);
CREATE INDEX IF NOT EXISTS idx_issukiai_kurejas ON Issukiai (Kurejo_ID);
CREATE INDEX IF NOT EXISTS idx_dalyviai_vartotojas ON Issukiu_dalyviai (Vartotojo_ID);
CREATE INDEX IF NOT EXISTS idx_progresas_issukis_vartotojas ON Progreso_irasai (Issukio_ID, Vartotojo_ID);
CREATE INDEX IF NOT EXISTS idx_taskai_vartotojas_data ON Tasku_irasai (Vartotojo_ID, Sukurta);
CREATE INDEX IF NOT EXISTS idx_grupes_savininkas ON Grupes (Savininko_ID);
