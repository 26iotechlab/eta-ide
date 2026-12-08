class OutOfStock(Exception):
    pass


class Inventory:
    def __init__(self, stock):
        self.stock = dict(stock)

    def available(self, sku):
        return self.stock.get(sku, 0)

    def remove(self, sku, qty):
        if self.available(sku) < qty:
            raise OutOfStock("not enough " + str(sku))
        self.stock[sku] = self.available(sku) - qty
