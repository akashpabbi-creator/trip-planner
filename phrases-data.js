// Phrases (job C): a FIXED list per language, no AI. Each row is [key, text, how to say it, tier, optional label when the sentence differs from the usual one].
// tier "A": quoted from a phrasebook or travel food guide page. tier "B": built by us from words and patterns that those pages confirm
// (for example "Non mangio" + carne + pesce). Sources and the check done before release: docs/phrases-sources.md.
// Food comes first because it matters most: eggitarian (veg, eggs, onion and garlic are fine), but no meat, fish, fish sauce, dashi,
// shrimp paste or meat stock.

export const BASICS = [["hello", "Hello"], ["please", "Please"], ["thanks", "Thank you"], ["excuse", "Excuse me"], ["howmuch", "How much is this?"], ["bill", "The bill, please"], ["toilet", "Where is the toilet?"], ["water", "Water"]];
export const FOOD = [["veg", "I eat vegetarian food"], ["nomeat", "No meat, no fish"], ["eggs", "Eggs are fine"], ["hasmeat", "Does this have meat or fish?"], ["vegdish", "Do you have a vegetarian dish?"], ["stock", "Is it made with meat stock or lard?"], ["nomeatf", "No meat, no fish (said by a woman)"], ["hasshrimp", "Is there shrimp paste in it?"], ["vegpho", "Do you have vegetarian pho?"],
  ["nofishsauce", "No fish sauce"], ["nooyster", "No oyster sauce"], ["noshrimp", "No shrimp paste"], ["nodashi", "No fish stock (dashi)"], ["nobonito", "No bonito flakes"]];
export const LABEL = Object.fromEntries([...BASICS, ...FOOD]);

export const LANGS = {
  it: { name: "Italian", rows: [
    ["veg", "Sono vegetariano / vegetariana.", "SOH-noh veh-jeh-tah-RYAH-noh / -ah", "A"],
    ["nomeat", "Non mangio carne, pollo, prosciutto o pesce.", "nohn MAHN-joh KAR-neh, POHL-loh, proh-SHOOT-toh oh PEH-sheh", "B"],
    ["eggs", "Le uova vanno bene.", "leh WOH-vah VAHN-noh BEH-neh", "B"],
    ["hasmeat", "Contiene carne o pesce?", "kohn-TYEH-neh KAR-neh oh PEH-sheh", "B"],
    ["vegdish", "Avete cibo vegetariano?", "ah-VEH-teh CHEE-boh veh-jeh-tah-RYAH-noh", "A"],
    ["stock", "È fatto con brodo di carne o con strutto?", "eh FAHT-toh kohn BROH-doh dee KAR-neh oh kohn STROOT-toh", "B"],
    ["hello", "Salve", "SAHL-veh", "A"], ["please", "Per favore", "pehr fah-VOH-reh", "A"], ["thanks", "Grazie", "GRAHT-tsyeh", "A"], ["excuse", "Mi scusi", "mee SKOO-zee", "A"],
    ["howmuch", "Quanto costa questo?", "KWAHN-toh KOHS-tah KWEHS-toh", "A"], ["bill", "Il conto, per favore.", "eel KOHN-toh, pehr fah-VOH-reh", "A"],
    ["toilet", "Dov'è un bagno?", "doh-VEH oon BAHN-yoh", "A"], ["water", "Acqua", "AHK-kwah", "A"]] },
  fr: { name: "French", rows: [
    ["veg", "Je suis végétarien / végétarienne.", "zhuh swee vey-zhey-tar-YENG / -YEN", "A"],
    ["nomeat", "Je ne mange ni viande, ni poulet, ni jambon, ni poisson.", "zhuh nuh monzh nee vee-AHND, nee poo-LEH, nee zhahm-BOHN, nee pwah-SOHN", "B"],
    ["eggs", "Les œufs, oui.", "lehz UH, wee", "B"],
    ["hasmeat", "Il y a de la viande ou du poisson dedans ?", "eel ee ah duh lah vee-AHND oo doo pwah-SOHN duh-DAHN", "B"],
    ["vegdish", "Avez-vous un plat végétarien ?", "ah-vay-VOO uhn plah vey-zhey-tar-YENG", "B"],
    ["stock", "C'est fait avec du bouillon de viande ou du saindoux ?", "say fay ah-VEK doo boo-YOHN duh vee-AHND oo doo sehn-DOO", "B"],
    ["hello", "Bonjour", "bawn-ZHOOR", "A"], ["please", "S'il vous plaît", "seel voo PLEH", "A"], ["thanks", "Merci", "merr-SEE", "A"], ["excuse", "Excusez-moi", "ehk-SKEW-zay MWAH", "A"],
    ["howmuch", "Combien ça coûte ?", "COMM-bee-yen SAH coot", "A"], ["bill", "L'addition, s'il vous plaît.", "lah-dee-SYOHN seel voo PLEH", "A"],
    ["toilet", "Où sont les toilettes ?", "OOH sohn leh twah-LET", "A"], ["water", "De l'eau plate / gazeuse", "duh LOH PLAT / gah-ZUHZ", "A"]] },
  es: { name: "Spanish", rows: [
    ["veg", "Soy vegetariano / vegetariana.", "soy beh-heh-tah-RYAH-noh / -nah", "A"],
    ["nomeat", "No como carne, pollo, jamón ni pescado.", "noh KOH-moh KAHR-neh, POH-yoh, hah-MOHN nee pehs-KAH-doh", "B"],
    ["eggs", "Huevos, sí.", "WEH-bohs, SEE", "B"],
    ["hasmeat", "¿Lleva carne o pescado?", "YEH-bah KAHR-neh oh pehs-KAH-doh", "B"],
    ["vegdish", "¿Tienen algún plato vegetariano?", "TYEH-nen ahl-GOON PLAH-toh beh-heh-tah-RYAH-noh", "B"],
    ["stock", "¿Lleva caldo de carne o manteca de cerdo?", "YEH-bah KAHL-doh deh KAHR-neh oh mahn-TEH-kah deh SEHR-doh", "B"],
    ["hello", "Hola", "OH-lah", "A"], ["please", "Por favor", "pohr fah-BOHR", "A"], ["thanks", "Gracias", "GRAH-syahs", "A"], ["excuse", "Disculpe", "dees-KOOL-peh", "A"],
    ["howmuch", "¿Cuánto cuesta?", "KWAHN-toh KWEHS-tah", "A"], ["bill", "La cuenta, por favor.", "lah KWEHN-tah, pohr fah-BOHR", "A"],
    ["toilet", "¿Dónde está el baño?", "DOHN-deh ehss-TAH EHL BAH-nyoh", "A"], ["water", "Agua", "AH-gwah", "A"]] },
  de: { name: "German", rows: [
    ["veg", "Ich bin Vegetarier / Vegetarierin.", "ikh bin vay-gay-TAH-ree-er / -een", "A"],
    ["nomeat", "Ich esse kein Fleisch und keinen Fisch.", "ikh ESS-uh kine FLYSH oont KY-nen FISH", "B"],
    ["eggs", "Eier sind in Ordnung.", "EYE-er zint in ORD-noong", "B"],
    ["hasmeat", "Ist Fleisch oder Fisch drin?", "ist FLYSH OH-der FISH drin", "B"],
    ["vegdish", "Haben Sie ein vegetarisches Gericht?", "HAH-ben zee ine vay-gay-TAH-rish-es guh-RIKHT", "B"],
    ["stock", "Ist das mit Fleischbrühe oder Schmalz gemacht?", "ist dahss mit FLYSH-brew-uh OH-der SHMAHLTS guh-MAKHT", "B"],
    ["hello", "Guten Tag", "GOO-ten tahk", "A"], ["please", "Bitte", "BIT-tuh", "A"], ["thanks", "Danke schön", "DAN-kuh shurn", "A"], ["excuse", "Entschuldigung", "ent-SHOOL-dee-goong", "A"],
    ["howmuch", "Wie viel kostet das?", "vee FEEL KOSS-tet dahss", "A"], ["bill", "Zahlen, bitte.", "TSAH-len, BIT-tuh", "A"],
    ["toilet", "Wo ist die Toilette, bitte?", "voh eest dee twah-LET-uh BIT-tuh", "A"], ["water", "Wasser", "VAH-ser", "A"]] },
  pt: { name: "Portuguese", rows: [
    ["veg", "Eu sou vegetariano / vegetariana.", "EH-oo soh veh-zheh-tah-ree-AH-noo / -nah", "A"],
    ["nomeat", "Não como carne, frango, presunto nem peixe.", "nowng KOH-moo KAR-neh, FRANG-goo, preh-ZOON-too nayng PAY-sheh", "B"],
    ["eggs", "Ovos, sim.", "OH-voosh, seeng", "B"],
    ["hasmeat", "Leva carne ou peixe?", "LEH-vah KAR-neh oh PAY-sheh", "B"],
    ["vegdish", "Têm algum prato vegetariano?", "tayng ahl-GOONG PRAH-too veh-zheh-tah-ree-AH-noo", "B"],
    ["stock", "Leva caldo de carne ou banha?", "LEH-vah KAHL-doo deh KAR-neh oh BAH-nyah", "B"],
    ["hello", "Olá", "oh-LAH", "A"], ["please", "Por favor", "poor fah-VOHR", "A"], ["thanks", "Obrigado / Obrigada", "oh-bree-GAH-doo (a man says) / oh-bree-GAH-dah (a woman says)", "A"], ["excuse", "Com licença", "kohng lee-SEHN-sah", "A"],
    ["howmuch", "Quanto custa isto?", "KWAN-too KOOSH-tah EESH-too", "A"], ["bill", "A conta, por favor.", "ah KOHN-tah, poor fah-VOHR", "A"],
    ["toilet", "Onde é a casa de banho?", "OHN-deh eh ah KAH-zah deh BAH-nyoo", "A"], ["water", "Água", "AH-gwah", "A"]] },
  el: { name: "Greek", rows: [
    ["veg", "Είμαι χορτοφάγος.", "EE-meh hor-toh-FAH-ghos", "A"],
    ["nomeat", "Δεν τρώω κρέας. Δεν τρώω ψάρι.", "den TROH-oh KREH-as. den TROH-oh PSAH-ree", "B"],
    ["eggs", "Τρώω αυγά.", "TROH-oh av-GHAH", "B"],
    ["hasmeat", "Έχει κρέας ή ψάρι αυτό;", "EH-hee KREH-as ee PSAH-ree af-TOH", "B"],
    ["vegdish", "Έχετε κάτι χορτοφαγικό;", "EH-heh-teh KAH-tee hor-toh-fa-yee-KOH", "B"],
    ["stock", "Έχει ζωμό κρέατος;", "EH-hee zoh-MOH KREH-ah-tos", "B"],
    ["hello", "Γεια σας", "ya sas", "A"], ["please", "Παρακαλώ", "pah-rah-kah-LOH", "A"], ["thanks", "Ευχαριστώ", "ef-hah-ree-STOH", "A"], ["excuse", "Με συγχωρείτε", "meh seen-hoh-REE-teh", "A"],
    ["howmuch", "Πόσο κάνει αυτό;", "POH-so KAH-nee af-TOH", "B"], ["bill", "Τον λογαριασμό, παρακαλώ.", "ton loh-ghah-ree-az-MOH, pah-rah-kah-LOH", "B"],
    ["toilet", "Πού είναι η τουαλέτα;", "poo EE-neh ee too-ah-LEH-tah", "A"], ["water", "Νερό", "neh-ROH", "B"]] },
  tr: { name: "Turkish", rows: [
    ["veg", "Ben vejetaryenim. Et yemem.", "ben veh-zheh-tar-yeh-NEEM. et yeh-MEHM", "B"],
    ["nomeat", "Et, tavuk ve balık yemem.", "et, tah-VOOK veh bah-LUHK yeh-MEHM", "B"],
    ["eggs", "Yumurta olur.", "yoo-moor-TAH oh-LOOR", "B"],
    ["hasmeat", "İçinde et, tavuk veya balık var mı?", "ee-chin-DEH et, tah-VOOK veh-YAH bah-LUHK var muh", "B"],
    ["vegdish", "Etsiz yemeğiniz var mı?", "et-SEEZ yeh-meh-ee-NEEZ var muh", "B"],
    ["stock", "İçinde et suyu veya tavuk suyu var mı?", "ee-chin-DEH et soo-YOO veh-YAH tah-VOOK soo-YOO var muh", "B", "Is there meat or chicken stock in it?"],
    ["hello", "Merhaba", "mehr-hah-BAH", "A"], ["please", "Lütfen", "LOOT-fen", "A"], ["thanks", "Teşekkür ederim", "teh-shek-KEWR eh-deh-REEM", "A"], ["excuse", "Bakar mısınız?", "bah-KAR muh-suh-NUHZ", "A"],
    ["howmuch", "Kaç para?", "kach pah-RAH", "A"], ["bill", "Hesap lütfen.", "heh-SAHP LOOT-fen", "A"],
    ["toilet", "Tuvalet nerede?", "too-vah-LET neh-reh-DEH", "A"], ["water", "Su", "soo", "A"]] },
  ja: { name: "Japanese", rows: [
    ["veg", "ベジタリアンです。", "bejitarian desu", "A"],
    ["nomeat", "肉と魚は食べません。", "niku to sakana wa tabemasen", "A"],
    ["eggs", "卵は食べられます。", "tamago wa taberaremasu", "B"],
    ["hasmeat", "これに肉や魚は入っていますか？", "kore ni niku ya sakana wa haitte imasu ka?", "B"],
    ["vegdish", "肉や魚を使っていない料理はありますか？", "niku ya sakana o tsukatte inai ryōri wa arimasu ka?", "A"],
    ["nodashi", "かつおや煮干しのだしも食べられません。", "katsuo ya niboshi no dashi mo taberaremasen", "A"],
    ["stock", "これに魚のだしは入っていますか？", "kore ni sakana no dashi wa haitte imasu ka?", "A", "Does this contain fish stock (dashi)?"],
    ["nobonito", "かつお節なしでお願いします。", "katsuobushi nashi de onegaishimasu", "A"],
    ["hello", "こんにちは", "konnichiwa", "A"], ["please", "お願いします", "onegaishimasu", "A"], ["thanks", "ありがとうございます", "arigatō gozaimasu", "B"], ["excuse", "すみません", "sumimasen", "A"],
    ["howmuch", "いくらですか？", "ikura desu ka?", "A"], ["bill", "お会計をお願いします。", "o-kaikei o onegaishimasu", "B"],
    ["toilet", "トイレはどこですか？", "toire wa doko desu ka?", "A"], ["water", "お水をください。", "o-mizu o kudasai", "B"]] },
  th: { name: "Thai", note: "A man ends with ครับ khráp. A woman ends with ค่ะ khâ, but in a question with คะ khá.", rows: [
    ["veg", "ผม / ดิฉัน กินมังสวิรัติ", "phǒm (man) / dì-chǎn (woman) kin mang-sà-wí-rát", "B"],
    ["nomeat", "ไม่เอาเนื้อสัตว์ ไม่เอาปลา ครับ / ค่ะ", "mâi ao néua sàt, mâi ao plaa, khráp / khâ", "A"],
    ["eggs", "กินไข่ได้ ครับ / ค่ะ", "kin khài dâi, khráp / khâ", "B"],
    ["hasmeat", "มีเนื้อสัตว์หรือปลาไหม ครับ / คะ", "mii néua sàt rʉ̌ʉ plaa mái, khráp / khá", "B"],
    ["vegdish", "มีอาหารมังสวิรัติไหม ครับ / คะ", "mii aa-hǎan mang-sà-wí-rát mái, khráp / khá", "A"],
    ["nofishsauce", "ไม่ใส่น้ำปลา ครับ / ค่ะ", "mâi sài nám plaa, khráp / khâ", "A"],
    ["nooyster", "ไม่ใส่น้ำมันหอย ครับ / ค่ะ", "mâi sài nám man hǒi, khráp / khâ", "B"],
    ["noshrimp", "ไม่ใส่กะปิ ครับ / ค่ะ", "mâi sài gà-pì, khráp / khâ", "A"],
    ["hello", "สวัสดี ครับ / ค่ะ", "sa-wat-dii khráp / khâ", "A"], ["thanks", "ขอบคุณ ครับ / ค่ะ", "khòp khun khráp / khâ", "A"], ["excuse", "ขอโทษ", "khǒo thôot", "A"],
    ["howmuch", "เท่าไหร่ ครับ / คะ", "thâo-rài khráp / khá", "B"], ["bill", "เก็บเงินด้วย", "kèp ngern dûai", "A"],
    ["toilet", "ห้องน้ำอยู่ที่ไหน", "hông náam yùu thîi nǎi", "A"], ["water", "น้ำเปล่า", "náam plào", "A"]] },
  vi: { name: "Vietnamese", rows: [
    ["veg", "Tôi ăn chay.", "toy an chai", "A"],
    ["nomeat", "Không thịt. Không cá.", "khohng tit. khohng kah", "B"],
    ["eggs", "Trứng thì được.", "chuhng tee duh-uhk", "B"],
    ["hasmeat", "Có thịt hoặc cá không?", "kaw tit hwak kah khohng", "B"],
    ["vegdish", "Có món chay không?", "kaw mon chai khohng", "B"],
    ["vegpho", "Có phở chay không?", "kaw fuh chai khohng", "B"],
    ["nofishsauce", "Không nước mắm.", "khohng nuhk mum", "A"],
    ["noshrimp", "Không mắm tôm.", "khohng mum tohm", "B"],
    ["hello", "Xin chào", "seen jow", "A"], ["please", "Làm ơn", "lam uhn", "A"], ["thanks", "Cảm ơn", "gahm uhn", "A"],
    ["howmuch", "Bao nhiêu tiền?", "bao nyew tyen", "A"], ["bill", "Thanh toán tiền giúp tôi.", "tang twan tyen zoop toy", "A"],
    ["toilet", "Nhà vệ sinh ở đâu?", "nya vay sin uh doh", "A"], ["water", "Nước", "nuhk", "A"]] },
  id: { name: "Indonesian", rows: [
    ["veg", "Saya vegetarian.", "SAH-yah veh-geh-tah-ree-AHN", "A"],
    ["nomeat", "Saya tidak makan daging, ayam, atau ikan.", "SAH-yah TEE-dahk MAH-kahn DAH-ging, AH-yahm, AH-tow EE-kahn", "B"],
    ["eggs", "Telur boleh.", "teh-LOOR BOH-leh", "B"],
    ["hasmeat", "Ada daging, ayam, atau ikan di dalamnya?", "AH-dah DAH-ging, AH-yahm, AH-tow EE-kahn dee dah-LAHM-nyah", "B"],
    ["vegdish", "Ada makanan vegetarian?", "AH-dah mah-KAH-nahn veh-geh-tah-ree-AHN", "B"],
    ["hasshrimp", "Ada terasi?", "AH-dah teh-RAH-see", "B"],
    ["noshrimp", "Tanpa terasi, ya.", "TAHN-pah teh-RAH-see, yah", "B"],
    ["hello", "Halo", "HAH-loh", "B"], ["please", "Tolong", "TOH-long", "B"], ["thanks", "Terima kasih", "teh-REE-mah KAH-see", "B"], ["excuse", "Permisi", "per-MEE-see", "B"],
    ["howmuch", "Berapa harganya?", "beh-RAH-pah har-GAH-nyah", "B"], ["bill", "Minta bonnya, ya.", "MIN-tah BON-nyah, yah", "B"],
    ["toilet", "Toilet di mana?", "TOY-let dee MAH-nah", "B"], ["water", "Air putih", "AH-eer POO-tih", "B"]] },
  hi: { name: "Hindi", rows: [
    ["veg", "मैं शाकाहारी हूँ।", "main shākāhārī hūn", "A"],
    ["nomeat", "मैं मांस और मछली नहीं खाता हूँ।", "main māns aur machlī nahīn khātā hūn", "B"],
    ["nomeatf", "मैं मांस और मछली नहीं खाती हूँ।", "main māns aur machlī nahīn khātī hūn", "B"],
    ["eggs", "अंडा चलेगा।", "anḍā chalegā", "B"],
    ["hasmeat", "इसमें मांस या मछली है?", "isme māns yā machlī hai?", "B"],
    ["vegdish", "शाकाहारी खाना है?", "shākāhārī khānā hai?", "B"],
    ["hello", "नमस्ते", "namaste", "A"], ["please", "कृपया", "kripayā", "A"], ["thanks", "धन्यवाद", "dhanyavād", "A"], ["excuse", "सुनिये", "suniye", "A"],
    ["howmuch", "कितना?", "kitnā", "A"], ["bill", "बिल लाइये।", "bil lāiye", "A"],
    ["toilet", "टॉयलेट कहाँ है?", "toilet kahān hai?", "A"], ["water", "पानी", "pānī", "A"]] },
};

// Brazil: the same list, with the Brazilian word for toilet.
LANGS.br = { name: "Portuguese (Brazil)", tag: "pt-BR", rows: LANGS.pt.rows.map((r) => (r[0] === "toilet" ? ["toilet", "Onde é o banheiro?", "OHN-jee eh oo bah-NYAY-roo", "B"] : r)) };

// Which language(s) to offer for a country (ISO code); the first is the default. Home is India, so India is Hindi.
export const OF_COUNTRY = {
  IT: ["it"], SM: ["it"], VA: ["it"], FR: ["fr"], MC: ["fr"], ES: ["es"], AD: ["es"], MX: ["es"], AR: ["es"], CO: ["es"], PE: ["es"], CL: ["es"], CU: ["es"],
  DE: ["de"], AT: ["de"], LI: ["de"], CH: ["de", "fr", "it"], BE: ["fr", "de"], LU: ["fr", "de"], PT: ["pt"], BR: ["br"], GR: ["el"], CY: ["el", "tr"], TR: ["tr"],
  JP: ["ja"], TH: ["th"], VN: ["vi"], ID: ["id"], IN: ["hi"],
};
// When the country is not known yet: a word in the destination or town.
export const OF_NAME = [
  ["italy|italia|italian|rome|roma|milan|milano|venice|venezia|florence|firenze|naples|napoli|amalfi|tuscany|toscana|sicily|sicilia|sardinia|sardegna", "IT"],
  ["japan|tokyo|kyoto|osaka|nara|hiroshima|hokkaido|okinawa", "JP"], ["thailand|bangkok|phuket|chiang mai|krabi|pattaya", "TH"],
  ["vietnam|hanoi|saigon|ho chi minh|da nang|hoi an", "VN"], ["indonesia|bali|jakarta|lombok|ubud", "ID"], ["greece|athens|santorini|crete|mykonos", "GR"],
  ["turkey|türkiye|turkiye|istanbul|cappadocia|antalya", "TR"], ["portugal|lisbon|lisboa|porto|algarve", "PT"], ["spain|madrid|barcelona|seville|andalusia", "ES"],
  ["france|paris|lyon|provence", "FR"], ["germany|berlin|munich|bavaria|hamburg", "DE"], ["switzerland|zurich|geneva|lucerne|zermatt", "CH"], ["austria|vienna|salzburg|innsbruck", "AT"],
  ["belgium|brussels|bruges|antwerp", "BE"], ["brazil|brasil|rio de janeiro|rio|sao paulo|são paulo", "BR"], ["mexico|méxico|cancun|cancún", "MX"], ["cyprus|nicosia|paphos", "CY"],
  ["netherlands|holland|amsterdam|rotterdam", "NL"], ["romania|bucharest", "RO"], ["slovenia|ljubljana", "SI"], ["poland|warsaw|krakow|kraków", "PL"], ["croatia|zagreb|dubrovnik|split", "HR"], ["hungary|budapest", "HU"], ["czechia|czech republic|prague", "CZ"], ["china|beijing|shanghai", "CN"], ["south korea|korea|seoul", "KR"],
  ["india|goa|delhi|mumbai|kerala|jaipur|rajasthan|bengaluru|bangalore", "IN"],
].map(([re, cc]) => [new RegExp(`(?<![\\p{L}])(?:${re})(?![\\p{L}])`, "iu"), cc]);
export const SOURCES = [
  ["Wikivoyage phrasebooks (Italian, French, Spanish, German, Portuguese, Turkish, Thai, Vietnamese, Hindi) as copied on Sygic Travel", "https://guides.travel.sygic.com/production/en/Italian_phrasebook"],
  ["Wikibooks, Vegan and vegetarian phrases (Italian)", "https://en.wikibooks.org/wiki/Vegan_and_vegetarian_phrases"],
  ["Get Around Japan, vegetarian phrases and dashi", "https://www.getaroundjapan.jp/?p=11472"],
  ["Messy Vegan Cook, vegetarian Thai phrases", "https://messyvegancook.com/vegetarian-thai-phrases-and-tips-on-ordering-vegan-food-in-thailand/"],
  ["Vietnam Tourism, a vegetarian guide to Vietnam", "https://vietnam.travel/things-to-do/vegetarian-guide-vietnam"],
  ["GreekPod101, I'm vegetarian in Greece", "https://www.greekpod101.com/lesson/survival-phrases-38-im-vegetarian-in-greece"],
  ["IndonesianPod101, I'm a vegetarian", "https://www.indonesianpod101.com/lesson/survival-phrases-45-im-a-vegetarian"],
  ["Omniglot, Greek and Japanese phrases", "https://omniglot.com/language/phrases/greek.php"],
];
