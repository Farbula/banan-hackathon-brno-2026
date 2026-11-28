// Demo režim AI asistenta: funguje bez API klíče i bez serveru.
// Odpovědi jsou připravené šablony, ČÍSLA V NICH POČÍTÁ ŽIVĚ MODEL (web/model.js) pro vybranou
// pojišťovnu a scénář. Otázky „co když“ převádí na scénář jednoduchý rozbor věty (pojišťovna,
// skupina péče, procenta, rizika). Používá ho web/assistant.js, když AI není k dispozici.
(function () {
  const D = window.DATA, M = window.MODEL, A = window.APP;
  const { bn, pct, nf } = A.fmt;
  const T = M.T, Y0 = M.ty(0), Ym1 = M.ty(-1), Ym2 = M.ty(-2), Ym3 = M.ty(-3), Yp1 = M.ty(1), Yp2 = M.ty(2);
  const insName = (i) => D.insNames[i];
  const segName = (k) => D.segments.find((s) => s.key === k).name;
  const shortSeg = (k) => segName(k).replace(/\s*\([^)]*\)\s*$/, "");
  const growth = (a, b) => (b ? (a / b - 1) * 100 : 0);
  const sgn = (v, d = 2) => (v > 0 ? "+" : "") + nf(d).format(v / 1e6);
  const rng = (b) => `${sgn(b.lo)} až ${sgn(b.hi)} mld. Kč`;
  const dc = (D.meta && D.meta.decrees) || {};
  const dzName = (y) => (dc[y] && dc[y].name) || `Důvodová zpráva k ÚV ${y}`;
  const dzRef = (y) => `${dzName(y)}${dc[y] && dc[y].tablePage ? ", str. " + dc[y].tablePage : ""}`;
  const KP = M.K;
  // české skloňování podle počtu: pl(4, "riziko", "rizika", "rizik")
  const pl = (n, one, few, many) => `${n} ${n === 1 ? one : n >= 2 && n <= 4 ? few : many}`;

  // bez diakritiky, malá písmena: "Proč je saldo záporné?" -> "proc je saldo zaporne?"
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const has = (text, stems) => stems.some((st) => text.includes(st));

  // ------------------------------------------------------------ živá čísla pro šablony
  function ctx() {
    const ins = A.state.ins, opt = A.state.opt;
    const f = M.forecast(ins, opt), base = M.forecast(ins, M.DEFAULTS);
    const p26 = D.costs[KP.plan1][ins], fz26 = D.fund[KP.plan1][ins];
    const drivers = M.SEG.map((k) => ({ k, d: f.seg[k] - p26.seg[k] })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
    return { ins, name: insName(ins), opt, f, base, p26, fz26, drivers, u: M.uncertainty(ins), rc: M.reconcile(), mzT: D.mz[Y0] };
  }
  const mzGrowth = (keys) => {
    const s = D.mz[Y0].seg;
    const b = keys.reduce((a, k) => a + (s[k] ? s[k][0] : 0), 0), f = keys.reduce((a, k) => a + (s[k] ? s[k][1] : 0), 0);
    return growth(f, b);
  };
  const groupKeys = (g) => D.segments.filter((s) => s.group === g).map((s) => s.key);

  // ------------------------------------------------------------ připravené otázky
  // keys = kmeny slov bez diakritiky (česky i slovensky); sec = části stránky, kam otázka patří
  const FAQ = [
    {
      id: "saldo", sec: ["prehled", "all"], q: `Proč vychází saldo ${Y0} tak, jak vychází?`,
      keys: ["saldo", "zapor", "deficit", "schod", "prebyt", "kladn", "vychaz", "strat", "zisk"],
      a: (c) => {
        const gI = growth(c.f.income, c.fz26.income), gH = growth(c.f.health, c.p26.total), top = c.drivers[0];
        return {
          answer: `${c.name} má v roce ${Y0} saldo ${bn(c.f.saldo, 2)}: příjmy ${bn(c.f.income, 2)} proti nákladům na zdravotní služby ${bn(c.f.health, 2)} a ostatnímu čerpání ${bn(c.f.other, 2)}. ` +
            `Příjmy rostou proti plánu ${Ym1} o ${pct(gI)}, náklady na péči o ${pct(gH)}. ${c.f.saldo < 0 ? "Náklady tedy převyšují příjmy." : "Příjmy tedy pokryjí náklady."}`,
          reasons: [
            `Náklady rostou podle indexů úhradové vyhlášky ${Y0} po segmentech péče; nejvíc přidá ${shortSeg(top.k).toLowerCase()} (${top.d >= 0 ? "+" : ""}${nf(0).format(top.d / 1e3)} mil. Kč).`,
            `Příjmy jsou predikce MZ ${nf(0).format(c.mzT.income / 1e6)} mld. Kč rozdělená podle podílu pojišťovny v plánu ${Ym1}.`,
            `Rozpětí podle minulých chyb modelu je ${rng(c.f.band)}${c.f.band.lo < 0 && c.f.band.hi > 0 ? ", takže znaménko salda není jisté" : ""}.`,
          ],
          sources: [dzRef(Y0), `Zdravotně pojistný plán ${Ym1}`, "Metodika, kroky 1–5"],
        };
      },
    },
    {
      id: "band", sec: ["prehled", "scenare", "pojistovny", "overeni", "all"], q: "Proč je rozpětí salda tak široké?",
      keys: ["rozpet", "rozpat", "neist", "nejist", "interval", "presn", "chyb", "sirok", "pasm", "tolerance"],
      a: (c) => ({
        answer: `Rozpětí salda ${Y0} pro ${c.name} je ${rng(c.f.band)}. Vychází z toho, jak se model mýlil na minulých letech: u nákladů o ${nf(2).format(c.u.costPct)} %, u příjmů o ${nf(2).format(c.u.incPct)} %. ` +
          `Saldo je malý rozdíl dvou velkých čísel (${bn(c.f.income, 1)} a ${bn(c.f.health, 1)}), takže i chyba v jednotkách procent znamená stovky milionů až miliardy korun.`,
        reasons: [
          `Náklady: chyba testu na roce ${c.u.btYear} (vlastní ${nf(2).format(c.u.ownCostPct)} %, aspoň chyba celého systému ${nf(2).format(c.u.systemCostPct)} %).`,
          `Příjmy: chyba odhadu příjmů MZ ${nf(2).format(c.u.mzIncPct)} % a posun podílu pojišťovny na příjmech ${nf(2).format(c.u.sharePct)} %.`,
          `Výhled ${Yp1}–${Yp2} má pásmo širší (× √2 a × √3), protože chyby se s roky sčítají.`,
          "Nejde o statistický interval s pravděpodobností, ale o typickou chybu modelu.",
        ],
        sources: ["Ověření výpočtu (test na minulých letech)", "Metodika, Rozpětí salda"],
      }),
    },
    {
      id: "drivers", sec: ["prehled", "struktury", "all"], q: "Co nejvíc táhne růst nákladů a proč?",
      keys: ["taha", "tah", "rust naklad", "naklady rost", "nejvic", "najviac", "pricin", "co zvys", "draz"],
      a: (c) => {
        const top = c.drivers.slice(0, 3);
        return {
          answer: `Náklady na zdravotní služby ${c.name} vzrostou z ${bn(c.p26.total, 2)} (plán ${Ym1}) na ${bn(c.f.health, 2)}. Nejvíc přidají: ` +
            top.map((x) => `${shortSeg(x.k).toLowerCase()} ${x.d >= 0 ? "+" : ""}${nf(0).format(x.d / 1e3)} mil. Kč`).join(", ") + ".",
          reasons: [
            "Velké segmenty (hlavně nemocnice) přidají nejvíc korun, i když rostou podobným tempem jako ostatní.",
            `Tempo každého segmentu je index z ${dzRef(Y0)} (odhad ${Y0} / očekávaná skutečnost ${Ym1}).`,
            `Výchozí částky jsou plán pojišťovny ${Ym1} korigovaný stejně jako MZ na očekávanou skutečnost.`,
          ],
          sources: [dzRef(Y0), "Struktury péče", "Přehled, graf Co nejvíc táhne růst nákladů"],
        };
      },
    },
    {
      id: "std", sec: ["pojistovny", "all"], q: "Co jsou standardizovaní pojištěnci a proč je používáte?",
      keys: ["standard", "prepocten", "prepocit", "vekov", "vek "],
      a: (c) => {
        const f = c.f;
        return {
          answer: `Standardizovaní pojištěnci jsou pojištěnci přepočtení podle nákladovosti: starší a chronicky nemocní se počítají víc, mladí a zdraví méně. ` +
            `${c.name} má ${nf(0).format(f.insured)} pojištěnců, ale ${nf(0).format(f.insuredStd)} standardizovaných (index ${nf(3).format(f.insuredStd / f.insured)}). ` +
            "Náklady na standardizovaného pojištěnce lze mezi pojišťovnami srovnávat bez vlivu věkové struktury.",
          reasons: [
            "Pojistné se mezi pojišťovny přerozděluje podle věku a nemocnosti pojištěnců.",
            `Proto počítáme: všichni pojištěnci × podíl pojišťovny na pojistném po přerozdělení (ř. 3 Základního fondu, ZPP ${Ym1}).`,
            "Saldo ani náklady v mld. Kč se tím nemění, jen náklady na jednoho pojištěnce.",
          ],
          sources: [`Základní fond zdravotního pojištění, ZPP ${Ym1}, ř. 3`, "Metodika, Standardizovaní pojištěnci"],
        };
      },
    },
    {
      id: "stdequal", sec: ["pojistovny"], q: "Proč se po standardizaci náklady na pojištěnce skoro neliší?",
      keys: ["nelis", "nelisi", "podobn", "stejn", "rovnak", "rozdil mezi pojist", "na pojistence", "na poistenca", "na hlavu"],
      a: () => {
        const per = D.insurers.map((i) => { const f = M.forecast(i, A.state.opt); return { i, v: (f.health * 1000) / f.insuredStd, raw: (f.health * 1000) / f.insured }; }).sort((a, b) => a.v - b.v);
        const lo = per[0], hi = per[per.length - 1];
        const rawLo = Math.min(...per.map((p) => p.raw)), rawHi = Math.max(...per.map((p) => p.raw));
        return {
          answer: `Na standardizovaného pojištěnce vychází náklady ${Y0} od ${nf(0).format(lo.v)} Kč (${insName(lo.i)}) do ${nf(0).format(hi.v)} Kč (${insName(hi.i)}). ` +
            `Na skutečného pojištěnce by rozdíl byl mnohem větší (${nf(0).format(rawLo)}–${nf(0).format(rawHi)} Kč). Většinu rozdílu tedy dělá věková a zdravotní skladba klientů, ne hospodaření pojišťovny.`,
          reasons: [
            "Pojišťovna se staršími klienty (VZP) má vyšší náklady na hlavu, ale zároveň víc standardizovaných pojištěnců.",
            "Po přepočtu zbývá rozdíl daný smluvní politikou a regionem.",
          ],
          sources: ["Srovnání pojišťoven", "Metodika, Standardizovaní pojištěnci"],
        };
      },
    },
    {
      id: "worst", sec: ["pojistovny", "all"], q: "Která pojišťovna dopadne nejhůř a proč?",
      keys: ["nejhur", "najhors", "nejlep", "najlep", "ktera pojist", "ktora poist", "porad", "srovnan", "porovn"],
      a: () => {
        const rows = D.insurers.map((i) => ({ i, f: M.forecast(i, A.state.opt) })).sort((a, b) => a.f.saldo / a.f.income - b.f.saldo / b.f.income);
        const w = rows[0], b = rows[rows.length - 1], sure = rows.filter((r) => r.f.band.hi < 0).map((r) => insName(r.i));
        return {
          answer: `Nejhůř vychází ${insName(w.i)} se saldem ${bn(w.f.saldo, 2)} (${pct((w.f.saldo / w.f.income) * 100)} příjmů), nejlépe ${insName(b.i)} se saldem ${bn(b.f.saldo, 2)} (${pct((b.f.saldo / b.f.income) * 100)}). ` +
            `V deficitu skončí ${rows.filter((r) => r.f.saldo < 0).length} ze ${rows.length} pojišťoven; i při typické chybě modelu ${sure.length ? sure.join(", ") : "žádná"}.`,
          reasons: [
            "Všechny pojišťovny dostávají stejné indexy růstu, liší se skladbou péče a výchozím plánem.",
            `Příjmy se dělí podle podílu v plánu ${Ym1}, takže rozhoduje, jak těsně byl plán ${Ym1} sestavený.`,
          ],
          sources: ["Srovnání pojišťoven", dzRef(Y0)],
        };
      },
    },
    {
      id: "index", sec: ["struktury", "all"], q: `Co znamená index ÚV ${Y0} u segmentu?`,
      keys: ["index", "koeficient", "tempo", "hodnota bodu", "kapitac"],
      a: () => {
        const k = A.state.seg || "nem", s = D.mz[Y0].seg[k];
        return {
          answer: `Index segmentu je poměr odhadu ${Y0} a očekávané skutečnosti ${Ym1} z tabulky MZ. Například ${shortSeg(k).toLowerCase()}: ${nf(0).format(s[1] / 1e3)} / ${nf(0).format(s[0] / 1e3)} mil. Kč = index ${nf(4).format(M.mzIndex(Y0, k))} (${pct(growth(s[1], s[0]))}). ` +
            "Náklady segmentu v prognóze = výchozí částka × index.",
          reasons: [
            "Vyhláška sama neuvádí jedno číslo, ceny stanovuje hodnotou bodu, kapitací, základní sazbou nebo stropem úhrady.",
            "MZ tyto změny převádí na růst segmentu a ten přebíráme, aby výsledek seděl s oficiálním dopadem.",
          ],
          sources: [dzRef(Y0), "Metodika, krok 2"],
        };
      },
    },
    {
      id: "mzdiff", sec: ["struktury", "all"], q: "Proč se Δ % z dat liší od růstu podle MZ?",
      keys: ["lisi od", "rozdil", "rozdiel", "liší", "lisi", "mz ", "ministerst", "p. b", "pb"],
      a: (c) => {
        const t = c.mzT;
        return {
          answer: `MZ měří růst od očekávané skutečnosti ${Ym1} (${bn(t.total[0], 1)}), kdežto Δ % z dat počítáme od plánu pojišťoven ${Ym1} (${t.total_zpp ? bn(t.total_zpp, 1) : "plán ZPP"}). ` +
            `Za celý systém MZ uvádí ${pct(growth(t.total[1], t.total[0]))}, proti plánu pojišťoven to je ${pct(growth(c.rc.modelAll, D.costs[KP.plan1].ALL.total))}.`,
          reasons: [
            "Kde MZ opravilo plán pojišťoven (očekávaná skutečnost ≠ plán), vznikne rozdíl; jinde je 0,0 p. b.",
            "U jednotlivé pojišťovny rozdíl dělá i jiná skladba péče než za celý systém.",
            "Úpravy ve Scénářích mění jen Δ % z dat, sloupec MZ je oficiální číslo.",
          ],
          sources: [dzRef(Y0), "Struktury péče, sloupce Růst dle MZ a Rozdíl"],
        };
      },
    },
    {
      id: "hosp_vs_gp", sec: ["struktury", "all"], q: "Proč rostou nemocnice jinak než praktičtí lékaři?",
      keys: ["nemocnic", "praktik", "praktic", "lekar"],
      a: () => {
        const gN = mzGrowth(groupKeys("Nemocnice")), gP = mzGrowth(["pl"]);
        return {
          answer: `Podle tabulky MZ (${dzRef(Y0)}) rostou nemocnice o ${pct(gN)} a praktičtí lékaři o ${pct(gP)}. Každý segment má ve vyhlášce vlastní úhradový mechanismus, proto se tempa liší.`,
          reasons: [
            "Nemocnice: základní sazba, DRG a individuální dohody; rozhoduje i objem péče a centrové léky.",
            "Praktičtí lékaři: kapitace a hodnota bodu za výkony.",
            "Nemocnice jsou největší segment, takže i menší tempo znamená nejvíc korun.",
          ],
          sources: [dzRef(Y0), "Struktury péče"],
        };
      },
    },
    {
      id: "income", sec: ["metodika", "prehled", "all"], q: `Jak počítáte příjmy a proč podle podílu v plánu ${Ym1}?`,
      keys: ["prijm", "prijem", "prijat", "vyber", "pojistn", "prerozdel", "podil", "podiel"],
      a: (c) => ({
        answer: `Příjmy ${Y0} jsou predikce MZ ${nf(0).format(c.mzT.income / 1e6)} mld. Kč za celý systém, rozdělená podle podílu pojišťovny na příjmech v plánu ${Ym1}. ${c.name}: ${bn(c.f.income, 2)}.`,
        reasons: [
          "Pojistné se přerozděluje podle věku a nemocnosti pojištěnců, takže podíl pojišťovny se mezi roky mění jen málo.",
          `Kolik se podíl reálně posunul, ukazuje rozpětí salda (u ${c.name} ${nf(2).format(c.u.sharePct)} % mezi ${Ym3} a ${Ym2}).`,
        ],
        sources: [dzRef(Y0), `Základní fond zdravotního pojištění, ZPP ${Ym1}`, "Metodika, krok 3"],
      }),
    },
    {
      id: "outlook", sec: ["metodika", "prehled", "scenare", "all"], q: `Proč výhled ${Yp1}–${Yp2} není vyhláška?`,
      keys: ["vyhled", "vyhlad", Yp1, Yp2, "buduc", "budouc", "dalsi rok", "mzd", "mezd"],
      a: (c) => ({
        answer: `Vyhláška platí jen na rok ${Y0}. Roky ${Yp1} a ${Yp2} jsou modelový výhled: náklady rostou indexy ÚV ${Y0} (nebo tempem nastaveným ve Scénářích), příjmy s objemem mezd podle predikce MF (${nf(1).format(D.mfWages[Yp1])} % a ${nf(1).format(D.mfWages[Yp2])} %). ` +
          `Saldo ${c.name}: ${bn(c.f.outlook[0].saldo, 2)} v roce ${Yp1} a ${bn(c.f.outlook[1].saldo, 2)} v roce ${Yp2}.`,
        reasons: [
          `Vyhlášku na rok ${Yp1} MZ vydá až na podzim ${Y0}.`,
          `Proto má výhled širší rozpětí (${rng(c.f.outlook[1].band)} v roce ${Yp2}).`,
        ],
        sources: [D.meta.mfSource || "Makroekonomická predikce MF", "Metodika, krok 6"],
      }),
    },
    {
      id: "accuracy", sec: ["overeni", "all"], q: `Jak přesný je model a proč se odhad roku ${Ym2} liší od skutečnosti?`,
      keys: ["presn", "test", "backtest", "overen", "overov", "spravn", "trefil", "skutecnost", "odhad roku", Ym2],
      a: (c) => {
        const bt = M.backtestActual(c.ins), all = M.backtestActual("ALL"), mz = M.mzOwnAccuracy()[0];
        return {
          answer: `Model jsme pustili na rok ${Ym2}, kde známe skutečnost: skutečnost ${Ym3} × indexy ÚV ${Ym2}. Pro ${c.name} se odhad nákladů trefil s chybou ${pct(bt.errPct, 2)}, za celý systém ${pct(all.errPct, 2)}. ` +
            (mz ? `Ministerstvo se tehdy u celého systému spletlo o ${pct(mz.errPct, 1)}.` : ""),
          reasons: [
            "Indexy jsou na úrovni celého systému, skutečný vývoj u pojišťovny závisí i na objemu péče a smlouvách.",
            "Odchylky segmentů se v součtu částečně vyruší, proto je chyba za systém menší.",
            "Z těchto chyb počítáme rozpětí salda.",
          ],
          sources: ["Ověření výpočtu", `Výroční zprávy ${Ym3} a ${Ym2}`, dzRef(Ym2)],
        };
      },
    },
    {
      id: "reconcile", sec: ["overeni", "metodika", "all"], q: "Jak víte, že výpočet sedí s ministerstvem?",
      keys: ["sedi", "zhod", "shod", "583", "oficial", "kontrol", "jak vite", "ako viete"],
      a: (c) => ({
        answer: `Prognóza ${Y0} za celý systém dává ${bn(c.rc.modelAll, 2)}, důvodová zpráva MZ uvádí ${bn(c.rc.mz, 2)} (rozdíl ${pct(c.rc.diffPct, 3)}). Součet sedmi pojišťoven dává přesně celý systém a příjmy ${bn(c.rc.incomeModel, 1)} odpovídají predikci MZ.`,
        reasons: [
          "Používáme stejný postup jako MZ: základ × index segmentu.",
          "Ve všech sešitech dává součet segmentů řádek „celkem“.",
          "Kontrola běží automaticky na každém pull requestu (testy).",
        ],
        sources: [dzRef(Y0), "Ověření výpočtu, Kontroly dat a výpočtu"],
      }),
    },
    {
      id: "sens", sec: ["scenare", "all"], q: "Jak se do salda promítají rizika z citlivostní analýzy MZ?",
      keys: ["citliv", "rizik", "prilezit", "alzheim", "zadank", "endoprot", "sestr"],
      a: () => {
        const s = D.mz[Y0].sensitivity || [], neg = s.filter((x) => x.value < 0), pos = s.filter((x) => x.value > 0);
        const sum = (a) => a.reduce((t, x) => t + x.value, 0);
        return {
          answer: `MZ v důvodové zprávě vyčíslilo ${pl(neg.length, "riziko", "rizika", "rizik")} (celkem ${bn(sum(neg), 1)}) a ${pl(pos.length, "příležitost", "příležitosti", "příležitostí")} (${bn(sum(pos), 1)}) pro saldo celého systému. ` +
            "Ve Scénářích je lze zapnout; každá položka se pojišťovně připíše podle jejího podílu na nákladech.",
          reasons: [
            `Největší riziko: ${neg.sort((a, b) => a.value - b.value)[0]?.label || "–"}.`,
            `Největší příležitost: ${pos.sort((a, b) => b.value - a.value)[0]?.label || "–"}.`,
            "Ve výchozí prognóze nejsou zapnuté, stejně jako v číslech MZ.",
          ],
          sources: [`${dzName(Y0)}${dc[Y0] && dc[Y0].sensitivityPages ? ", citlivostní analýza str. " + dc[Y0].sensitivityPages : ", citlivostní analýza"}`, "Scénáře"],
        };
      },
    },
    {
      id: "scen", sec: ["scenare"], q: "Proč scénář mění saldo právě o tolik?",
      keys: ["scenar", "posuvn", "o tolik", "zmen", "nastaven"],
      a: (c) => {
        const dS = c.f.saldo - c.base.saldo;
        const parts = [
          ["příjmy", c.f.income - c.base.income], ["náklady na péči", -(c.f.health - c.base.health)], ["rizika a příležitosti MZ", c.f.sens - c.base.sens],
        ].filter((p) => Math.abs(p[1]) >= 500);
        return {
          answer: Math.abs(dS) < 500
            ? `Scénář je teď stejný jako vyhláška, saldo ${Y0} pro ${c.name} je ${bn(c.f.saldo, 2)}. Posuňte posuvník nebo vyberte připravený scénář a zeptejte se znovu.`
            : `Scénář mění saldo ${Y0} pro ${c.name} o ${sgn(dS)} mld. Kč na ${bn(c.f.saldo, 2)}. Rozklad: ` + parts.map((p) => `${p[0]} ${sgn(p[1])} mld.`).join(", ") + ".",
          reasons: [
            "Úprava růstu skupiny o 1 p. b. změní náklady o 1 % základu této skupiny.",
            "Úprava příjmů v % se týká příjmů pojišťovny.",
            "U každého posuvníku je napsáno, o kolik sám mění saldo.",
          ],
          sources: ["Scénáře", "Metodika, krok 5"],
        };
      },
    },
    {
      id: "basemode", sec: ["scenare", "metodika", "struktury"], q: "Co znamená „Podle MZ“, „Plán pojišťoven“ a „Nezávislý odhad“?",
      keys: ["podle mz", "plan pojist", "zaklad", "vychozi", "korekc", "ocekavan", "nezavisl", "vlastni odhad"],
      a: (c) => ({
        answer: `„Podle MZ“ vezme plán pojišťovny na rok ${Ym1} a opraví ho po segmentech na očekávanou skutečnost ${Ym1} z důvodové zprávy, stejně jako to dělá ministerstvo. „Plán pojišťoven“ použije plán bez opravy. ` +
          `Za celý systém je očekávaná skutečnost ${bn(c.mzT.total[0], 1)} proti plánu ${c.mzT.total_zpp ? bn(c.mzT.total_zpp, 1) : "pojišťoven"}.`,
        reasons: [
          (() => { const e = M.ownEstimate(c.ins); return e ? `„Nezávislý odhad“ nevychází z plánů, ale ze skutečnosti ${e.baseYear} × indexy ÚV ${e.indexYear} × (1 + ${nf(2).format(e.biasPct)} % za podhodnocení metody v testu). Pro ${c.name}: ${bn(e.total, 2)} proti ${bn(e.mzTotal, 2)} podle MZ (${pct(growth(e.total, e.mzTotal))}).` : ""; })(),
          `S nezávislým odhadem vychází saldo ${Y0} pro ${c.name} ${bn(M.forecast(c.ins, Object.assign({}, c.opt, { baseMode: "own" })).saldo, 2)} místo ${bn(M.forecast(c.ins, Object.assign({}, c.opt, { baseMode: "os" })).saldo, 2)}.`,
          "Doporučujeme „Podle MZ“: jen tak výsledek sedí s oficiálním dopadem vyhlášky; nezávislý odhad ukazuje riziko, že náklady jsou už letos vyšší.",
        ].filter(Boolean),
        sources: [dzRef(Y0), "Metodika, krok 1"],
      }),
    },
    {
      id: "other", sec: ["prehled", "metodika"], q: "Co je ostatní čerpání (fondy)?",
      keys: ["ostatni cerp", "fond", "provoz", "preventi"],
      a: (c) => ({
        answer: `Ostatní čerpání jsou výdaje mimo péči: příděly do provozního fondu, fondu prevence a dalších fondů. Rostou stejně jako u MZ${c.mzT.other_funds ? ` (z ${nf(1).format(c.mzT.other_funds[0] / 1e6)} na ${nf(1).format(c.mzT.other_funds[1] / 1e6)} mld. Kč za systém)` : ""}. ${c.name}: ${bn(c.f.other, 2)} v roce ${Y0}.`,
        reasons: ["Saldo = příjmy − náklady na zdravotní služby − ostatní čerpání."],
        sources: [dzRef(Y0), "Metodika, krok 4"],
      }),
    },
    {
      id: "sources", sec: ["metodika", "all"], q: "Odkud jsou data?",
      keys: ["odkud", "odkial", "zdroj", "data", "sesit", "vyrocn", "odkiaľ"],
      a: () => ({
        answer: `Náklady a příjmy pojišťoven jsou z výročních zpráv a zdravotně pojistných plánů (${M.PERIODS.map((p) => p.key).join(", ")}). Indexy růstu a citlivostní analýza z důvodových zpráv MZ k úhradovým vyhláškám, růst mezd z predikce MF.`,
        reasons: ["Všechny roky a čísla se berou z dat (data/config.json → web/data.js), ne natvrdo z kódu."],
        sources: Object.keys(dc).sort().map(dzRef).concat([D.meta.mfSource || "Makroekonomická predikce MF ČR"]),
      }),
    },
    {
      id: "method", sec: ["metodika", "all"], q: `Jak simulátor celkově počítá prognózu ${Y0}?`,
      keys: ["jak pocit", "ako pocit", "pocita", "vypocet", "vypocit", "metod", "postup", "celkov", "funguje", "prognoz"],
      a: (c) => ({
        answer: `Náklady ${Y0} = plán pojišťovny ${Ym1} (opravený na očekávanou skutečnost) × index každého segmentu z důvodové zprávy MZ. Příjmy = predikce MZ rozdělená podle podílu pojišťovny. Saldo = příjmy − náklady − ostatní čerpání (+ zapnutá rizika). ` +
          `Výsledek za systém ${bn(c.rc.modelAll, 2)} sedí s MZ.`,
        reasons: ["Postup kopíruje důvodovou zprávu MZ a rozpadá ji na pojišťovny.", `Výhled ${Yp1}–${Yp2} je model, ne vyhláška.`, "Přesnost ověřujeme na minulých letech."],
        sources: [dzRef(Y0), "Metodika a zdroje"],
      }),
    },
    {
      id: "limits", sec: ["metodika", "all"], q: "Co simulátor neumí?",
      keys: ["neum", "nevi", "omezen", "obmedz", "limit", "slabin"],
      a: () => ({
        answer: "Indexy jsou na úrovni celého systému, pro jednotlivé pojišťovny se mohou lišit podle věkové struktury a smluv. Léky na recept a prostředky na poukaz vyhláška neupravuje, přebíráme odhad MZ. Detailní model nemocnic (DRG, počty případů) chybí, protože data nejsou veřejná.",
        reasons: ["Proto ukazujeme rozpětí salda podle minulých chyb modelu."],
        sources: ["Metodika, Omezení"],
      }),
    },
  ];

  function rank(question, section) {
    const t = " " + norm(question) + " ";
    return FAQ.map((e) => {
      let score = e.keys.reduce((s, k) => s + (t.includes(norm(k)) ? (k.length > 5 ? 2 : 1) : 0), 0);
      if (score && (e.sec.includes(section) || section === "all")) score += 1;
      return { e, score };
    }).sort((a, b) => b.score - a.score);
  }

  // odpověď ve stejném tvaru jako /api/why (+ demo, suggestions)
  function why(question, section) {
    const r = rank(question, section);
    const c = ctx();
    if (!r[0].score) {
      const sugg = FAQ.filter((e) => e.sec.includes(section)).slice(0, 3).map((e) => e.q);
      return {
        demo: true, matched: null,
        answer: "Na tuhle otázku v demo režimu nemám připravenou odpověď. Zkuste některou z nabízených otázek, nebo spusťte server s API klíčem pro živou AI.",
        reasons: [], sources: [], not_in_data: "", suggestions: sugg.length ? sugg : FAQ.slice(0, 3).map((e) => e.q),
      };
    }
    const best = r[0].e, out = best.a(c);
    const sugg = r.slice(1).filter((x) => x.score).slice(0, 2).map((x) => x.e.q);
    return Object.assign({ not_in_data: "" }, out, { demo: true, matched: best.q, suggestions: sugg });
  }

  // ------------------------------------------------------------ otázka „co když“ -> scénář
  const INS_TOKENS = { vzp: "111", vozp: "201", cpzp: "205", ozp: "207", zps: "209", zpmv: "211", rbp: "213", 111: "111", 201: "201", 205: "205", 207: "207", 209: "209", 211: "211", 213: "213" };
  const GROUP_STEMS = [
    ["Nemocnice", ["nemocnic", "lozkov", "akutn", "hospital", "jednodenn"]],
    ["Primární péče", ["praktik", "praktic", "primarn", "zubar", "stomat", "gynek"]],
    ["Ambulantní specializovaná péče", ["ambulan", "specialist", "dialyz", "fyzio"]],
    ["Centrové léky", ["centrov", "biologick"]],
    ["Domácí a sociální péče", ["domaci", "socialn", "home care"]],
    ["Komplement", ["laborator", "komplement", "radiolog", "rdg"]],
    ["Následná péče a lázně", ["nasledn", "lazn", "dlouhodob"]],
    ["Doprava a záchranka", ["doprav", "zachran", "zzs"]],
    ["Léky a prostředky (mimo vyhlášku)", ["recept", "lekarn", "pomuck", "prostredk", "leky na"]],
  ];
  const UP = ["vic", "viac", "vyss", "draz", "rychlej", "zvys", "naros", "narast", "stoup", "vzros", "pridaj", "pridat", "navys", "nad "];
  const DOWN = ["mene", "menej", "mensi", "niz", "pomalej", "sniz", "usetr", "slabs", "pod ", "kles", "propad", "spadn", "uber"];
  const SENS_STEMS = {
    vyber: ["vyssi vyber", "vyber pojistn"], naklady26: ["nizsi naklady", "trend"], provoz: ["uspor", "provozni fond"],
    ezadanka: ["zadank"], tep: ["endoprot", "tep"], sestry: ["sestr"], alzheimer: ["alzheim"], ockpers: ["ockovan personal", "ockovani person"],
    objem: ["objem", "deregul"], fondy: ["vydaju provoz", "fondy rostou", "vyssi rust vydaju"], slevy: ["slev"], transf: ["transform"],
  };

  function scenario(question) {
    const t = " " + norm(question) + " ";
    const tokens = t.split(/[^a-z0-9]+/).filter(Boolean);
    const sc = { kind: "scenario", ins: A.state.ins, baseMode: "os", incomeAdjPct: 0, groupAdj: [], sensitivity: [], outlookIncomeAdjPct: 0, interpretation: "", unsupported: "", demo: true };
    const seen = [];

    // pojišťovna
    const insTok = tokens.find((x) => INS_TOKENS[x]);
    sc.insExplicit = true;
    if (insTok) sc.ins = INS_TOKENS[insTok];
    else if (has(t, ["zamestnanec", "szp"])) sc.ins = "SZP";
    else if (has(t, ["cely system", "celem system", "cely sytem", "vsechny pojist", "vsetky poist", "cely trh", "vsechny", "vsetky"])) sc.ins = "ALL";
    else sc.insExplicit = false;

    // vysvětlení místo scénáře
    const hasNumber = /\d/.test(t.replace(/\b(19|20)\d\d\b/g, ""));
    // „Jak dopadne ZPMV?“ bez připravené odpovědi: ukázat výchozí prognózu té pojišťovny (scénář bez změn)
    if (!hasNumber && /^\s*(proc|prec|co je|co znamena|co su|co jsou|jak |ako |odkud|odkial|vysvetli|vysvetl|kdo |kto )/.test(t) && (!insTok || rank(question, "all")[0].score)) {
      sc.kind = "explain"; sc.interpretation = "Otázka na vysvětlení, ne nový scénář."; return sc;
    }

    // rizika a příležitosti MZ
    const sens = D.mz[Y0].sensitivity || [];
    if (has(t, ["vsechna rizika", "vsetky rizika", "vsech rizik", "naplni", "potvrdi"])) sens.filter((s) => s.value < 0).forEach((s) => sc.sensitivity.push(s.id));
    if (has(t, ["vsechny prilezit", "vsetky prilezit", "prilezitosti"])) sens.filter((s) => s.value > 0).forEach((s) => sc.sensitivity.push(s.id));
    Object.entries(SENS_STEMS).forEach(([id, st]) => { if (sens.find((s) => s.id === id) && has(t, st) && !sc.sensitivity.includes(id)) sc.sensitivity.push(id); });
    if (sc.sensitivity.length) seen.push("rizika MZ");

    // věty rozdělené na části: "nemocnice o 1 % víc a příjmy o 2 % méně"
    const clauses = t.split(/,|;| a | aj | plus | pricemz | a zaroven /);
    clauses.forEach((cl) => {
      const m = cl.match(/([+\-−]?\s*\d+(?:[.,]\d+)?)\s*(%|p\.?\s*b|procent|percent|mld|miliard)/);
      if (!m) return;
      let v = parseFloat(m[1].replace(/\s|−/g, (x) => (x === "−" ? "-" : "")).replace(",", "."));
      if (!/[+\-−]/.test(m[1])) v = Math.abs(v) * (has(cl, DOWN) && !has(cl, UP) ? -1 : 1);
      const unitMld = /mld|miliard/.test(m[2]);
      if (has(cl, ["2028", "2029", "vyhled", "vyhlad", "mzd", "mezd", "dalsich let"])) {
        sc.outlookIncomeAdjPct = v; seen.push("výhled"); return;
      }
      if (has(cl, ["prijm", "prijem", "vyber", "pojistn", "poistn", "inkas"])) {
        sc.incomeAdjPct = unitMld ? Math.round((v * 1e6 / D.mz[Y0].income) * 10000) / 100 : v; seen.push("příjmy");
        if (unitMld && sc.sensitivity.includes("vyber")) sc.sensitivity = sc.sensitivity.filter((x) => x !== "vyber");
        return;
      }
      const g = GROUP_STEMS.find(([name, st]) => A.GROUPS.includes(name) && has(cl, st));
      if (g && !unitMld) { sc.groupAdj.push({ group: g[0], pp: v }); seen.push(g[0]); }
    });
    // "nemocnice dostanou víc" bez čísla -> 1 p. b.
    if (!sc.groupAdj.length) {
      GROUP_STEMS.forEach(([name, st]) => {
        if (A.GROUPS.includes(name) && has(t, st) && (has(t, UP) || has(t, DOWN)) && !/\d\s*(%|p\.?\s*b)/.test(t)) {
          sc.groupAdj.push({ group: name, pp: has(t, DOWN) && !has(t, UP) ? -1 : 1 }); seen.push(name + " (±1 p. b.)");
        }
      });
    }
    if (has(t, ["plan pojist", "plan poist", "bez korekc", "bez oprav"])) sc.baseMode = "zpp";
    if (has(t, ["nezavisl", "vlastni odhad", "vlastny odhad", "nas odhad", "vyssi naklady " + Ym1, "naklady " + Ym1 + " budou vyssi", "skutecnost " + Ym1 + " vyssi"])) sc.baseMode = "own";

    const parts = [
      ...sc.groupAdj.map((g) => `${g.group} ${pct(g.pp).replace("%", "p. b.")}`),
      ...sc.sensitivity.map((id) => sens.find((s) => s.id === id).label),
      sc.incomeAdjPct ? `příjmy ${Y0} ${pct(sc.incomeAdjPct)}` : "",
      sc.outlookIncomeAdjPct ? `příjmy ${Yp1}+ ${pct(sc.outlookIncomeAdjPct).replace("%", "p. b.")}` : "",
      sc.baseMode === "own" ? `základ ${Ym1}: nezávislý odhad skutečnosti` : sc.baseMode === "zpp" ? `základ ${Ym1}: plán pojišťoven` : "",
    ].filter(Boolean);
    sc.interpretation = parts.length
      ? `Rozumím tomu jako scénář pro ${insName(sc.ins)}: ${parts.join(", ")}${/\.$/.test(parts[parts.length - 1]) ? "" : "."}`
      : `Ve větě jsem nenašel změnu, kterou umím nastavit. Ukazuji výchozí prognózu pro ${insName(sc.ins)}.`;
    // žádná změna k nastavení: je to otázka na vysvětlení (např. „Která pojišťovna dopadne nejhůř?“),
    // ne scénář. Výchozí prognózu ukázat jen tehdy, když se ptá na konkrétní pojišťovnu a nic jiného nesedí.
    if (!parts.length && (!insTok || rank(question, "all")[0].score)) {
      sc.kind = "explain"; sc.interpretation = "Otázka na vysvětlení, ne nový scénář."; return sc;
    }
    // dotaz jen na pojišťovnu („Jak dopadne ZPMV?“): výchozí prognóza podle vyhlášky, žádná výtka
    if (!parts.length) sc.interpretation = `Výchozí prognóza pro ${insName(sc.ins)} podle vyhlášky, bez úprav.`;
    return sc;
  }

  // ------------------------------------------------------------ popis výsledku scénáře (místo /api/explain)
  function explain(question, sc, results) {
    const b = results.vychozi_prognoza, s = results.scenar;
    const kS = `saldo_${Y0}_mld`, d = s[kS] - b[kS];
    const f = M.forecast(sc.ins, sum2opt(sc));
    const parts = [
      ["vyšší příjmy", "nižší příjmy", s[`prijmy_${Y0}_mld`] - b[`prijmy_${Y0}_mld`]],
      ["nižší náklady na péči", "vyšší náklady na péči", -(s[`naklady_${Y0}_mld`] - b[`naklady_${Y0}_mld`])],
      ["příležitosti z analýzy MZ", "rizika z analýzy MZ", s.dopad_rizik_MZ_mld],
    ].filter((p) => Math.abs(p[2]) >= 0.005).sort((x, y) => Math.abs(y[2]) - Math.abs(x[2]));
    const fm = (v) => (v > 0 ? "+" : "") + nf(2).format(v);
    const answer = Math.abs(d) < 0.005
      ? `Saldo ${Y0} pro ${results.pojistovna} zůstává ${nf(2).format(s[kS])} mld. Kč jako ve výchozí prognóze.`
      : `Saldo ${Y0} pro ${results.pojistovna} se proti výchozí prognóze ${d > 0 ? "zlepší" : "zhorší"} o ${nf(2).format(Math.abs(d))} mld. Kč na ${nf(2).format(s[kS])} mld. Kč.` +
        (parts.length ? ` Hlavní důvod: ${parts[0][2] > 0 ? parts[0][0] : parts[0][1]} (${fm(parts[0][2])} mld. Kč).` : "") +
        ` Rozpětí podle minulých chyb modelu: ${rng(f.band)}.`;
    const highlights = [
      `Saldo ${Y0}: ${nf(2).format(b[kS])} → ${nf(2).format(s[kS])} mld. Kč`,
      `Výhled ${Yp2} (model, ne vyhláška): ${nf(2).format(s[`saldo_${Yp2}_mld`])} mld. Kč`,
      ...parts.slice(1, 3).map((p) => `${p[2] > 0 ? p[0] : p[1]}: ${fm(p[2])} mld. Kč`),
    ];
    return { answer, highlights, demo: true };
  }
  function sum2opt(sc) {
    const o = JSON.parse(JSON.stringify(M.DEFAULTS));
    o.baseMode = sc.baseMode || "os"; o.incomeAdjPct = sc.incomeAdjPct || 0; o.outlookIncomeAdjPct = sc.outlookIncomeAdjPct || 0;
    (sc.groupAdj || []).forEach((g) => (o.groupAdjPct[g.group] = g.pp));
    (sc.sensitivity || []).forEach((id) => (o.sensitivity[id] = true));
    return o;
  }

  // ------------------------------------------------------------ čtečka: uložené ručně ověřené hodnoty
  // doc id "dz2027" -> rok 2027; vrací tvar podobný /api/extract (bez AI, z data/mz/uvRRRR.json)
  function extract(docId) {
    const year = +(String(docId).match(/\d{4}/) || [])[0];
    const m = D.mz[String(year)];
    if (!m) return null;
    const rows = D.segments.filter((s) => m.seg[s.key] && (m.seg[s.key][0] || m.seg[s.key][1])).map((s) => ({ label: s.name, base: m.seg[s.key][0], forecast: m.seg[s.key][1] }));
    return {
      demo: true, seconds: 0,
      extracted: {
        year, table_page: (dc[year] && dc[year].tablePage) || "–", base_label: m.base_label || `očekávaná skutečnost ${year - 1}`,
        income_total_mld: m.income ? m.income / 1e6 : 0, rows,
        sensitivity: (m.sensitivity || []).map((s) => ({ label: s.label, value_mld: s.value / 1e6, page: (dc[year] && dc[year].sensitivityPages) || "–" })),
        key_changes: [],
      },
    };
  }

  // ------------------------------------------------------------ jedna otázka v panelu: odpověď + akce
  // Vrací stejný tvar jako /api/ask (server/ai.py): kind, answer, reasons, sources, navigate {tab, ins, seg},
  // apply_scenario, scenario, export_pdf, unsupported. Akce provede assistant.js přes window.APP.
  const TAB_STEMS = [
    ["pojistovny", ["srovnan", "porovnan", "porovn"]], ["struktury", ["struktur", "segment", "druhy pece"]],
    ["scenare", ["scenar"]], ["overeni", ["overen", "backtest"]], ["metodika", ["metodik", "zdroje"]],
    ["nemocnice", ["nemocnic", "fn brno", "mou", "noc"]], ["ai", ["citack", "ctecka"]], ["prehled", ["prehled", "prehlad", "uvod", "hlavni stran", "pojistovny", "poistovne"]],
  ];
  const NAV_VERB = ["ukaz", "zobraz", "prepni", "otevr", "chod", "jdi ", "prejdi", "vrat se", "kde je", "kde najdu", "pozri", "podivam", "otvor"];
  const FOLLOW = /^\s*(a |a co|a pro|a pre|a kdyz|a ked|a keby|a kdyby|co takhle|a ted|a teraz|a jeste|a este|taky|tiez|i pro|aj pre|navic|navyse|k tomu)/;
  function segFromText(t) {
    let best = null, bestLen = 0;
    D.segments.forEach((sg) => {
      const words = norm(sg.name).replace(/\s*\(.*\)/, "").split(/[^a-z]+/).filter((w) => w.length >= 5);
      // kmen 5 znaků: "lékaři" i "lékaře", "praktičtí" i "praktické", česky i slovensky
      if (words.length && words.every((w) => t.includes(w.slice(0, 5))) && words.join("").length > bestLen) { best = sg.key; bestLen = words.join("").length; }
    });
    return best;
  }
  const tabFromText = (t) => { const x = TAB_STEMS.find(([, st]) => has(t, st)); return x ? x[0] : ""; };
  const tabName = (id) => (A.tabTitle ? A.tabTitle(id) : id);
  const blank = () => ({ kind: "other", answer: "", reasons: [], sources: [], navigate: { tab: "", ins: "", seg: "" }, apply_scenario: false, scenario: null, export_pdf: false, unsupported: "", demo: true, suggestions: [] });
  const changesOf = (sc) => sc.groupAdj.length || sc.sensitivity.length || sc.incomeAdjPct || sc.outlookIncomeAdjPct || sc.baseMode !== "os";
  const pick = (sc) => ({ ins: sc.ins, baseMode: sc.baseMode, incomeAdjPct: sc.incomeAdjPct, groupAdj: sc.groupAdj.slice(), sensitivity: sc.sensitivity.slice(), outlookIncomeAdjPct: sc.outlookIncomeAdjPct });
  function describe(sc) {
    const sens = D.mz[Y0].sensitivity || [];
    const parts = [
      ...sc.groupAdj.map((g) => `${g.group} ${pct(g.pp).replace("%", "p. b.")}`),
      ...sc.sensitivity.map((id) => (sens.find((s) => s.id === id) || {}).label).filter(Boolean),
      sc.incomeAdjPct ? `příjmy ${Y0} ${pct(sc.incomeAdjPct)}` : "",
      sc.outlookIncomeAdjPct ? `příjmy ${Yp1}+ ${pct(sc.outlookIncomeAdjPct).replace("%", "p. b.")}` : "",
      sc.baseMode === "own" ? `základ ${Ym1}: nezávislý odhad` : sc.baseMode === "zpp" ? `základ ${Ym1}: plán pojišťoven` : "",
    ].filter(Boolean);
    const txt = parts.length ? parts.join(", ") : "beze změn proti vyhlášce";
    return `Scénář pro ${insName(sc.ins)}: ${txt}${/\.$/.test(txt) ? "" : "."}`;
  }
  // odpověď z připravených otázek pro jinou pojišťovnu (bez trvalé změny stavu)
  function whyFor(question, section, ins) {
    const keep = A.state.ins;
    if (ins) A.state.ins = ins;
    try { return why(question, section); } finally { A.state.ins = keep; }
  }

  function ask(question, ctx, history) {
    history = history || [];
    const t = " " + norm(question) + " ";
    const out = blank(), last = history[history.length - 1];
    const sc = scenario(question);
    const follow = !!last && (FOLLOW.test(t) || t.trim().split(/\s+/).length <= 4);

    // export do PDF jen na výslovné přání
    if (has(t, ["export", "pdf", "vytisk", "vytlac"]) && has(t, ["export", "stahn", "uloz", "vytvor", "vytisk", "vytlac", "udelej", "sprav"])) {
      return Object.assign(out, { kind: "navigate", export_pdf: true, answer: `Připravuji PDF aktuální záložky (${tabName(ctx.tab)}).` });
    }
    // navazující otázka na scénář: "a pro ZPMV?", "a keby aj príjmy klesli o 1 %?"
    if (follow && last.kind === "scenario" && last.scenario && (sc.insExplicit || changesOf(sc))) {
      const m = JSON.parse(JSON.stringify(last.scenario));
      if (sc.insExplicit) m.ins = sc.ins;
      sc.groupAdj.forEach((g) => { m.groupAdj = m.groupAdj.filter((x) => x.group !== g.group).concat([g]); });
      sc.sensitivity.forEach((id) => { if (!m.sensitivity.includes(id)) m.sensitivity.push(id); });
      if (sc.incomeAdjPct) m.incomeAdjPct = sc.incomeAdjPct;
      if (sc.outlookIncomeAdjPct) m.outlookIncomeAdjPct = sc.outlookIncomeAdjPct;
      if (sc.baseMode !== "os") m.baseMode = sc.baseMode;
      return Object.assign(out, { kind: "scenario", apply_scenario: true, scenario: m, navigate: { tab: "scenare", ins: m.ins, seg: "" }, answer: describe(m) });
    }
    // navazující otázka na vysvětlení pro jinou pojišťovnu: "a pro VZP?"
    if (follow && last.kind === "explain" && last.question && sc.insExplicit && !changesOf(sc)) {
      const r = whyFor(last.question, ctx.tab, sc.ins);
      return Object.assign(out, { kind: "explain", answer: r.answer, reasons: r.reasons || [], sources: r.sources || [], matched: r.matched, navigate: { tab: "", ins: sc.ins, seg: "" } });
    }
    // nový scénář
    if (sc.kind === "scenario" && changesOf(sc)) {
      const m = pick(sc);
      return Object.assign(out, { kind: "scenario", apply_scenario: true, scenario: m, navigate: { tab: "scenare", ins: m.ins, seg: "" }, answer: describe(m), unsupported: sc.unsupported });
    }
    // navigace: "ukaž praktické lékaře", "přepni na srovnání", "ukaž ZPMV"
    const seg = segFromText(t), tab = tabFromText(t);
    const shortIns = sc.insExplicit && t.trim().split(/\s+/).length <= 3;
    if ((has(t, NAV_VERB) && (seg || tab || sc.insExplicit)) || shortIns) {
      out.kind = "navigate";
      out.navigate = { tab: seg ? "struktury" : tab, ins: sc.insExplicit ? sc.ins : "", seg: seg || "" };
      const bits = [seg ? `vývoj segmentu ${segName(seg)}` : tab ? `záložku ${tabName(tab)}` : "", sc.insExplicit ? `pojišťovnu ${insName(sc.ins)}` : ""].filter(Boolean);
      out.answer = `Ukazuji ${bits.join(" a ")}.`;
      if (sc.insExplicit) {
        const f = M.forecast(sc.ins, A.state.opt);
        out.answer += ` Saldo ${Y0} pro ${insName(sc.ins)}: ${bn(f.saldo, 2)} (rozpětí ${rng(f.band)}).`;
      }
      return out;
    }
    // vysvětlení z připravených odpovědí (pro pojišťovnu z otázky, jinak vybranou)
    const r = whyFor(question, ctx.tab, sc.insExplicit ? sc.ins : null);
    return Object.assign(out, {
      kind: r.matched ? "explain" : "other", answer: r.answer, reasons: r.reasons || [], sources: r.sources || [],
      matched: r.matched, suggestions: r.suggestions || [], navigate: { tab: "", ins: sc.insExplicit ? sc.ins : "", seg: "" },
    });
  }

  window.DEMO = { why, scenario, explain, extract, ask, FAQ, questionsFor: (section) => FAQ.filter((e) => e.sec.includes(section)).map((e) => e.q) };
})();
