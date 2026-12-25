// Turns a Flighty export into this app's CSV columns. Loaded only when someone imports one.
// Flighty writes airlines as three-letter codes (UAL) with the bare number (1604), and times as the airport's local clock.
const fromFlighty = (() => {
  // Three-letter code, two-letter code and, for airlines that are not in AIRLINES, the name.
  const LIST = `AAL AA|ACA AC|AFR AF|AIC AI|AMX AM|ASA AS|FIN AY|JBU B6|BAW BA|CPA CX|DAL DL|UAE EK|ETD EY|FFT F9|RYR FR|AAY G4|HAL HA|IBE IB|IGO 6E|JAL JL|KAL KE|KLM KL|DLH LH|SWR LX|ANA NH|NKS NK|ANZ NZ|QFA QF|QTR QR|SAS SK|SIA SQ|THY TK|TAP TP|EZY U2|UAL UA|VTI UK|ALK UL|VIR VS|SWA WN|WJA WS|JLL S2|WOW WW
|EJU EC easyJet|EZS DS easyJet|RUK RK Ryanair|IBS I2 Iberia Express|ANE YW Air Nostrum|CFE CJ British Airways|EDV 9E Endeavor Air|SKW OO SkyWest|RPA YX Republic Airways|ENY MQ Envoy Air|JIA OH PSA Airlines|PDT PT Piedmont|ASH YV Mesa|GJS G7 GoJet|QXE QX Horizon Air|JZA QK Jazz|ROU RV Air Canada Rouge
|TRS FL AirTran|VRD VX Virgin America|AWE US US Airways|COA CO Continental|NWA NW Northwest|SCX SY Sun Country|MXY MX Breeze|VXP XP Avelo|KAP 9K Cape Air|SIL 3M Silver Airways|JSX XE JSX|POE PD Porter|TSC TS Air Transat|FLE F8 Flair|SWG WG Sunwing
|VOI Y4 Volaris|VIV VB Viva|CMP CM Copa|AVA AV Avianca|LAN LA LATAM|TAM JJ LATAM|LPE LP LATAM Peru|GLO G3 Gol|AZU AD Azul|ARG AR Aerolíneas Argentinas|SKU H2 Sky Airline|BWA BW Caribbean Airlines|JAT JA JetSMART
|AEA UX Air Europa|VLG VY Vueling|AUA OS Austrian|BEL SN Brussels Airlines|EWG EW Eurowings|CFG DE Condor|TUI X3 TUI fly|TOM BY TUI|EIN EI Aer Lingus|EXS LS Jet2|BEE BE Flybe|LOG LM Loganair|NAX DY Norwegian|NOZ DY Norwegian|WIF WF Widerøe|ICE FI Icelandair|FPY OG PLAY|BTI BT airBaltic|LOT LO LOT Polish Airlines|CSA OK Czech Airlines|WZZ W6 Wizz Air|WUK W9 Wizz Air|WMT W4 Wizz Air|ROT RO TAROM|AEE A3 Aegean|OAL OA Olympic Air|PGT PC Pegasus|SXS XQ SunExpress|ITY AZ ITA Airways|AZA AZ Alitalia|DLA EN Air Dolomiti|CLH CL Lufthansa CityLine|TRA HV Transavia|TVF TO Transavia|HOP A5 HOP!|CTN OU Croatia Airlines|ASL JU Air Serbia|AUI PS Ukraine International|BER AB Air Berlin|GWI 4U Germanwings|LGL LG Luxair|MON ZB Monarch|TCX MT Thomas Cook|AMC KM Air Malta|KMM KM KM Malta Airlines|AFL SU Aeroflot|SBI S7 S7 Airlines|EDW WK Edelweiss|OCN 4Y Discover Airlines|VOE V7 Volotea|CRL SS Corsair|LZB FB Bulgaria Air|NOS NO Neos
|SVA SV Saudia|KNE XY flynas|FAD F3 flyadeal|GFA GF Gulf Air|KAC KU Kuwait Airways|JZR J9 Jazeera Airways|OMA WY Oman Air|OMS OV SalamAir|FDB FZ flydubai|ABY G9 Air Arabia|RJA RJ Royal Jordanian|MEA ME Middle East Airlines|ELY LY El Al|ISR 6H Israir|AIZ IZ Arkia|MSR MS EgyptAir|RAM AT Royal Air Maroc|TAR TU Tunisair|DAH AH Air Algérie|ETH ET Ethiopian|KQA KQ Kenya Airways|SAA SA South African Airways|SFR FA FlySafair|RWD WB RwandAir|MAU MK Air Mauritius
|SEJ SG SpiceJet|AKJ QP Akasa Air|AXB IX Air India Express|IAD I5 AIX Connect|GOW G8 Go First|JAI 9W Jet Airways|PIA PK PIA|BBC BG Biman|RNA RA Nepal Airlines|DRK KB Druk Air
|CCA CA Air China|CES MU China Eastern|CSN CZ China Southern|CHH HU Hainan Airlines|CSZ ZH Shenzhen Airlines|CXA MF XiamenAir|CSC 3U Sichuan Airlines|CQH 9C Spring Airlines|CRK HX Hong Kong Airlines|HKE UO HK Express|HDA KA Cathay Dragon|AMU NX Air Macau|CAL CI China Airlines|EVA BR EVA Air|SJX JX STARLUX|TTW IT Tigerair Taiwan|AAR OZ Asiana|JJA 7C Jeju Air|JNA LJ Jin Air|TWB TW T'way Air|ABL BX Air Busan|APZ YP Air Premia|APJ MM Peach|SKY BC Skymark|JJP GK Jetstar Japan|SFJ 7G StarFlyer|ADO HD Air Do|SNJ 6J Solaseed Air|TZP ZG ZIPAIR
|THA TG Thai Airways|BKP PG Bangkok Airways|AIQ FD Thai AirAsia|NOK DD Nok Air|TLM SL Thai Lion Air|TVJ VZ Thai Vietjet|HVN VN Vietnam Airlines|VJC VJ Vietjet|BAV QH Bamboo Airways|MAS MH Malaysia Airlines|AXM AK AirAsia|XAX D7 AirAsia X|MXD OD Batik Air Malaysia|TGW TR Scoot|SLK MI SilkAir|GIA GA Garuda Indonesia|LNI JT Lion Air|BTK ID Batik Air|CTV QG Citilink|AWQ QZ Indonesia AirAsia|PAL PR Philippine Airlines|CEB 5J Cebu Pacific|APG Z2 Philippines AirAsia|RBA BI Royal Brunei|KHV K6 Air Cambodia
|JST JQ Jetstar|VOZ VA Virgin Australia|RXA ZL Rex|FJI FJ Fiji Airways|THT TN Air Tahiti Nui|ANG PX Air Niugini|NBT N0 Norse Atlantic|UBT Z0 Norse Atlantic|FBU BF French bee|MGL OM MIAT|KZR KC Air Astana|UZB HY Uzbekistan Airways|AHY J2 Azerbaijan Airlines
|RZO S4 Azores Airlines|SAT SP Azores Airlines|KLC WA KLM|EFW A0 British Airways|MAY MW Malta Air|JAF TB TUI|TFL OR TUI|OAW 2L Helvetic Airways|SEH GQ SKY express|TVS QS Smartwings|CCM XK Air Corsica|IBB NT Binter|EVE E9 Iberojet|BRX TF BRA|FLI RC Atlantic Airways|GRL GL Air Greenland|TKJ VF AJet|WAZ 5W Wizz Air|SVR U6 Ural Airlines|DTR DX DAT
|WEN WR WestJet|UCA C5 CommuteAir|AWI ZW Air Wisconsin|DWI DM Arajet|BHS UP Bahamasair|CAY KX Cayman Airways|FWI TX Air Caraïbes|LXP LU LATAM|LNE XL LATAM|ARE 4C LATAM|JAP JZ JetSMART|JES WJ JetSMART|TAI TA Avianca|BOV OB Boliviana de Aviación|CUB CU Cubana|RPB P5 Wingo
|LNK 4Z Airlink|PRF PW Precision Air|UGD UR Uganda Airlines|ATC TC Air Tanzania|APK P4 Air Peace|REU UU Air Austral|SEY HM Air Seychelles|ABQ PA Airblue|UBG BS US-Bangla Airlines|BHA U4 Buddha Air|NYT YT Yeti Airlines|IAW IA Iraqi Airways
|DKH HO Juneyao Air|CDG SC Shandong Airlines|CSH FM Shanghai Airlines|GCR GS Tianjin Airlines|LKE 8L Lucky Air|CBJ JD Capital Airlines|UIA B7 UNI Air|MDA AE Mandarin Airlines|ASV RS Air Seoul|ESR ZE Eastar Jet|FDA JH Fuji Dream Airlines|JTA NU Japan Transocean Air|JAC JC Japan Air Commuter|JSA 3K Jetstar Asia|FFM FY Firefly|LAO QV Lao Airlines|WON IW Wings Air|SJV IU Super Air Jet`;
  const CODES = new Map(LIST.replace(/\n/g, '').split('|').map(s => { const [three, two, ...name] = s.split(' '); return [three, { two, name: name.join(' ') }]; }));
  const NAMES = new Map([...CODES.values()].filter(c => c.name).map(c => [c.two, c.name]));
  const clock = s => /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)/.exec(s) || [];
  // rows is the parsed file, headings first. A canceled flight becomes null, so the lines keep their numbers.
  return (rows, airlines, head) => {
    const at = Object.fromEntries(rows[0].map((h, i) => [h.trim().toLowerCase(), i]));
    return [head, ...rows.slice(1).map(r => {
      const get = k => (r[at[k]] ?? '').trim();
      if (/^(true|yes|1)$/i.test(get('canceled'))) return null;
      const [, left, off] = clock(get('gate departure (scheduled)') || get('take off (scheduled)')), [, came, on] = clock(get('gate arrival (scheduled)') || get('landing (scheduled)'));
      const turned = get('diverted to').toUpperCase(), later = off && on ? Math.round((Date.parse(came) - Date.parse(left)) / 864e5) : 0;
      const code = get('airline').toUpperCase(), c = CODES.get(code), two = c?.two || (/^[A-Z0-9]{2}$/.test(code) ? code : ''), no = get('flight').toUpperCase().replace(/\s+/g, '');
      const row = {
        date: left || get('date').slice(0, 10), from: get('from'), to: turned || get('to'),
        airline: c?.name || airlines[two] || NAMES.get(two) || get('airline'),
        number: /^\d/.test(no) && !/^\d[A-Z]\d/.test(no) ? (two || code) + no : no,
        time: off ? off + (on && !turned ? `-${on}${later ? (later > 0 ? '+' : '') + later : ''}` : '') : '',
        note: [get('notes').replace(/\.$/, ''), get('aircraft type name'), get('seat') && `Seat ${get('seat')}`, turned && `Diverted from ${get('to')}`].filter(Boolean).join('. '),
      };
      return head.map(k => row[k] || '');
    })];
  };
})();
