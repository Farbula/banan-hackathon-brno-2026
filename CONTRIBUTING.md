# Jak pracujeme – tím Banán

Návod pro členy týmu. Popis simulátoru pro porotu je v [README.md](README.md), úkoly v [TODO.md](TODO.md).

## Vetvy

- `main` – stabilná verzia, ktorú odovzdávame. Priamo sem nepushujeme.
- `dev` – spoločná pracovná vetva, sem sa spájajú hotové časti.
- Osobné vetvy (každý pracuje vo svojej):

| Člen | Vetva |
|---|---|
| Peter (Farbula) | `feature/peter` |
| Legersky0 | `feature/legersky0` |
| matkurbel-cmd | `feature/matkurbel-cmd` |
| lolo6prsty | `feature/lolo6prsty` |

## Ako začať

```bash
git clone https://github.com/Farbula/banan-hackathon-brno-2026.git
cd banan-hackathon-brno-2026
git checkout feature/<tvoja-vetva>     # napr. feature/legersky0
# ... práca ...
git add .
git commit -m "Popis zmeny"
git push
```

Potom otvor Pull Request do `dev`.

## Tím

- Peter (Farbula)
- Legersky0
- matkurbel-cmd
- lolo6prsty
