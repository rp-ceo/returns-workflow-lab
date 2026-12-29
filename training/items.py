from itertools import product
import random
import re
import unicodedata

import torch
from torch import nn


PRODUCTS = (
    "boots,shoes,slippers,trainers,sneakers,heels,blouse,shirt,t-shirt,socks,dress,coat,"
    "sweater,jacket,jeans,scarf,skirt,shorts,belt,hat,watch,gloves,bag,backpack,earrings,"
    "phone,laptop,headphones,charger,umbrella,mug,table,speaker,bottle,hoodie,jumper,"
    "suitcase,blazer,lamp,stool,book,shirt,tennis shoes,tea set,wool jumper,hiking boots,"
    "botas,zapatos,chaqueta,camisa,camiseta,vestido,zapatillas,jersey,bolso,abrigo,"
    "vaqueros,pantalon,sombrero,gafas,reloj,paraguas,cargador,movil,sudadera,mochila,"
    "falda,botines,bufanda,bolso de mano,lampara de mesa,sandalias,bolsa,"
    "scarf,trousers,beanie,dresses,parasol,tea towel,skirt,glasses,denim shirt,"
    "green hiking shoes,earbuds,headset,phone case,boot,raincoat,teapot,sofa,blender,"
    "lamp,sandals,blusa,mirror,boots,boot,sneaker,mugs,camera,keyboard,monitors,monitor,"
    "mouse,computer,hoodies,knife,tablet,bag,backpack,bags,phone,ring,hats,coats,zipper,"
    "anillo,caja,camara,telefono,altavoz,pantalones,vestidos,botella,camisas,libro,taza"
).split(",")

PREFIXES = (
    "can i return my|i need to return this|i want to return these|please take back my|"
    "the|could i return a|i bought a|can i send the|i ordered the|my|send back my|"
    "i'd like to exchange my|can i post the|returning my|may i send back this|return|"
    "it's a|a pair of|could i ship my|can i get a refund on this|i'd like to return an|"
    "is there any chance i could return my|how long do i have to return a|the pair of|"
    "i want to send back some|my new|can i return a pair of|how do i return the|"
    "quiero devolver mi|quiero devolver el|puedo devolver la|me gustaria devolver las|"
    "voy a devolver un|me compre una|la|tengo una|mis|he recibido unos|mi|quisiera devolver los"
).split("|")

SUFFIXES = (
    "|please|today|that i ordered|that i bought yesterday|that i just received|back|"
    "are too small|doesn't fit|i bought|in my order|is broken|has a rip|without the box|"
    "arrived damaged|was torn|that was delivered|is too big|are too large|are huge|i purchased|"
    "came in pieces|arrived today|has already split|is still unused|are brand new|se ha roto|"
    "tiene un defecto|estan rotos|que recibi|me va mal|porque no me gusta|que pedi|"
    "for a refund|for free|in the wrong size|as it is damaged|unworn|is still sealed|"
    "but i have lost the receipt|with tags on|and i need a refund|how can i do it|"
    "because i changed my mind|for an exchange|from last week|if i opened the box|"
    "sin usar|porque no me queda bien|que compre|tiene una mancha|me queda grande|"
    "esta roto|me llegaron mal|por favor|si ya no tengo la caja|y necesito ayuda"
).split("|")

NO_ITEM = (
    "can i return it|can i return this|i'd like to return something|where is my order|"
    "please process my refund|return this for free|can i return a product|can i get a label|"
    "can i return my order|what are your opening hours|do i need original packaging|"
    "can i make a return|what is your return policy|where is my return label|i want my money back|"
    "i need to return some items|i need the return address|can i send them back|"
    "i haven't used it|it is still in its original box|they are too small|it is unopened|"
    "i don't have my receipt|i would like a refund|i never opened the package|"
    "i have a problem|the item i received|send it to my house|do not return this item|"
    "it is unused with the tags on|where is my delivery|what are my options|"
    "quiero devolver mi pedido|como puedo devolver esto|quiero hacer una devolucion|"
    "el producto no me queda|estado del pedido|no encuentro el numero|como se hace|"
    "tengo la etiqueta puesta|sin abrir|me lo quiero quedar|ya no me interesa|mi tarjeta|"
    "i was charged twice|can i return this if it arrived damaged|i see a tear in the lining|"
    "the size is wrong|the fit is wrong|will it work|i received the wrong size|"
    "i can see a hole in it|they are brand new|what is the status|can you check|"
    "my bank account|my purchase|the price|the tracking number|my parcel arrived|"
    "the colour is different|the sole split|there is a stain|without a box|the courier|"
    "i want to return these|how much will this cost|my card|the payment|the fee|"
    "como puedo hacerlo|me queda mal|la talla no es la correcta|el color es diferente|"
    "la talla es incorrecta|quiero devolverlo|solo necesito devolverla|quiero devolverlos|"
    "donde lo tengo que mandar|mi pedido ha llegado|no me convence|el articulo esta roto|"
    "ella no la quiere|la suela tiene un problema|tengo dos cargos|no se como funciona"
).split("|")


def tokenise(text):
    plain = (
        unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()
    )
    return re.findall(r"[a-z]+(?:[-'][a-z]+)*", plain)


def examples():
    rng = random.Random(23)
    for prefix, suffix in product(PREFIXES, SUFFIXES):
        item = tokenise(rng.choice(PRODUCTS))
        if rng.random() < 0.5:
            item = ["?"] * rng.randrange(1, 4)
        if rng.random() < 0.5:
            item = ["?"] + item if rng.random() < 0.7 else item + ["?"]
        yield tokenise(prefix), item, tokenise(suffix)
    for phrase in NO_ITEM:
        yield tokenise(phrase), [], []
    for product_name in PRODUCTS:
        yield [], tokenise(product_name), []
    for prefix in PREFIXES:
        for n in range(1, 6):
            for name in ("", rng.choice(PRODUCTS), rng.choice(PRODUCTS)):
                yield tokenise(prefix), ["?"] * n + tokenise(name), []
                yield tokenise(prefix), tokenise(name) + ["?"] * n, []
    for _ in range(40):
        fragment = ["?"] * rng.randrange(1, 5)
        yield fragment + tokenise(rng.choice(NO_ITEM)), [], []
        yield tokenise(rng.choice(NO_ITEM)) + fragment, [], []


class Tagger(nn.Module):
    def __init__(self, vocab):
        super().__init__()
        self.embedding = nn.Embedding(vocab, 12)
        self.context = nn.Linear(7 * 12, 32)
        self.score = nn.Linear(32, 1)

    def forward(self, tokens):
        x = self.embedding(tokens).flatten(1)
        return self.score(self.context(x).tanh()).flatten()


def train_tagger():
    data = list(examples())
    lexicon = sorted(
        {w for group in data for segment in group for w in segment} - {"?"}
    )
    vocabulary = ["<pad>", "?"] + lexicon
    indexes = {word: i for i, word in enumerate(vocabulary)}
    windows = {}
    for left, span, right in data:
        tokens = [0] * 3 + [indexes[w] for w in left + span + right] + [0] * 3
        for i in range(len(tokens) - 6):
            window = tuple(tokens[i : i + 7])
            windows[window] = int(len(left) <= i < len(left + span))

    x = torch.tensor(list(windows))
    y = torch.tensor(list(windows.values()), dtype=torch.float32)
    tagger = Tagger(len(vocabulary))
    opt = torch.optim.AdamW(tagger.parameters(), lr=0.015)
    loss = nn.BCEWithLogitsLoss()
    for _ in range(16):
        for rows in torch.randperm(len(x)).split(256):
            error = loss(tagger(x[rows]), y[rows])
            opt.zero_grad()
            error.backward()
            opt.step()
    return vocabulary, tagger
