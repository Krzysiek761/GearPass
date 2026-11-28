CREATE TABLE equipment (
    id serial PRIMARY KEY,
    name text NOT NULL,
    category text NOT NULL,
    status text NOT NULL
);
INSERT INTO equipment (name, category, status) VALUES ('Aparat testowy', 'Foto', 'Dostępny');
