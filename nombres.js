// Listas independientes de nombres para el Simulador de Órbitas

const PLANET_NAMES = [
  'Kaelis', 'Vondar', 'Nymphea', 'Ostara', 
  'Cindral', 'Thalos', 'Mirwen', 'Drakon', 'Vesper', 
  'Aurel', 'Nyxar', 'Zephyra', 'Boreas', 'Calyx', 
  'Drusil', 'Emberis', 'Frosth', 'Solara',
  // Simples
  'Quorin', 'Velmara', 'Tarsis', 'Ignis', 'Luneth',
  'Pyrrhos', 'Selune', 'Orinthal', 'Vaelor', 'Kryos',
  'Aetheris', 'Morvane', 'Sylthan', 'Nerida', 'Xanthor',
  'Ravok', 'Ophira', 'Tundral', 'Elyon', 'Cryon', 'Eclipse',
  // Compuestos
  'Astravel', 'Novaheim', 'Solmyr', 'Vexmara', 'Duskvale',
  'Ironholt', 'Starfall', 'Gloomspire', 'Sunreach', 'Stormhold',
  'Emberfall', 'Frostmere', 'Shadowmere', 'Lightfall', 'Dawnspire',
  'Nightreach', 'Skyforge', 'Deepvoid', 'Highmoon', 'Ashvale',
  'Cinderhelm', 'Glaciemar', 'Thornwake', 'Ravenmoor', 'Goldcrest',
  'Silverbrook', 'Blackreach', 'Whitestar', 'Redhollow', 'Greywatch',
  // Más exóticos / alienígenas
  'Xythera', 'Zorvath', 'Quelith', 'Vrynn', 'Ithara',
  'Ozmara', 'Ulthar', 'Yrdis', 'Erevos', 'Nyxalis',
  'Thal\'Zir', 'Korr-Vex', 'Ael-Phira', 'Mor-Zul', 'Serakh',
  'Vael-Quon', 'Dros-Ikar', 'Zyn-Talos', 'Ur-Vesh', 'Kael-Drun'
];

const MOON_NAMES = [
  'Ío', 'Europa', 'Titán', 'Ganimedes', 'Calisto', 
  'Rea', 'Dione', 'Tetis', 'Mimas', 'Encélado', 
  'Fobos', 'Deimos', 'Tritón', 'Nereida', 'Miranda', 
  'Ariel', 'Umbriel', 'Ofelia', 'Puck', 'Caribe',
  // Griegos / romanos
  'Perséfone', 'Hécate', 'Selene', 'Helios', 'Eos',
  'Nix', 'Hipérion', 'Jápeto', 'Crono', 'Océano',
  'Prometeo', 'Epimeteo', 'Pandora', 'Atlante', 'Proteo',
  'Ananké', 'Carón', 'Estigia', 'Iris', 'Eris',
  // Nórdicos
  'Odín', 'Thor', 'Loki', 'Freya', 'Baldr',
  'Fenrir', 'Jörmungandr', 'Hel', 'Sif', 'Tyr',
  'Yggdrasil', 'Bifröst', 'Valquiria', 'Skadi', 'Idunn',
  // Polinesios
  'Tangaroa', 'Maui', 'Pele', 'Kanaloa', 'Hina',
  'Rangi', 'Papa', 'Tāne', 'Rūaumoko', 'Lono',
  // Hindúes
  'Chandra', 'Soma', 'Rahu', 'Ketu', 'Indra',
  'Agni', 'Vayu', 'Varuna', 'Yama', 'Durga',
  // Chinos
  'Chang,e', 'Houyi', 'Yutu', 'Jade', 'Guanyin',
  'Xiwangmu', 'Taibai', 'Yuè', 'Tiāngǒu', 'Zhūquè',
  // Americanos / nativos
  'Quetzalcoatl', 'Tezcatlipoca', 'Huitzilopochtli', 'Xolotl', 'Coatlicue',
  'Itzamná', 'Kukulkán', 'Ixchel', 'Nanahuatzin', 'Tonatiuh',
  // Egipcios
  'Thoth', 'Anubis', 'Horus', 'Isis', 'Osiris',
  'Sekhmet', 'Bastet', 'Nut', 'Geb', 'Apep',
  // Mesopotámicos
  'Enki', 'Enlil', 'Inanna', 'Marduk', 'Nergal',
  'Tiamat', 'Ereshkigal', 'Shamash', 'Nanna', 'Utu',
  // Japoneses
  'Amaterasu', 'Tsukuyomi', 'Susanoo', 'Izanagi', 'Izanami',
  // Compuestas de una palabra
  'Lunara', 'Selenea', 'Nyxara', 'Helionis', 'Astremis',
  'Titanor', 'Eurothys', 'Cryovara', 'Stellune', 'Umbrion',
  // Exóticas (apóstrofo / guion)
  "Chang'e-Prime", 'Rā-Hina', 'Tānemaui', 'Nyx-Thal', 'Sel-Var',
  'Quetzal-Xol', 'Amateras-U', 'Ymir-Kron', 'Rangi-Pele', 'Anubis-Sekh',
];