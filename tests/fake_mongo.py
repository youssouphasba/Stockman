"""Collection Mongo asynchrone minimale, en mémoire, pour les tests unitaires.

Elle ne couvre que les opérateurs utilisés par les modules testés ; tout opérateur
inconnu lève une erreur afin qu'un test ne passe jamais par accident.
"""

import copy
import re
from types import SimpleNamespace

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

_MISSING = object()


def _get(doc, path):
    current = doc
    parts = path.split(".")
    for position, part in enumerate(parts):
        if isinstance(current, list):
            if part.isdigit():
                index = int(part)
                if index >= len(current):
                    return _MISSING
                current = current[index]
                continue
            # Comme MongoDB : « items.product_id » lit le champ dans chaque élément du tableau.
            rest = ".".join(parts[position:])
            values = [_get(item, rest) for item in current]
            return [value for value in values if value is not _MISSING] or _MISSING
        if not isinstance(current, dict) or part not in current:
            return _MISSING
        current = current[part]
    return current


def _matches_condition(value, condition):
    if isinstance(condition, dict) and set(condition) == {"$elemMatch"}:
        return isinstance(value, list) and any(
            isinstance(item, dict) and matches(item, condition["$elemMatch"]) for item in value
        )
    if isinstance(value, list) and isinstance(condition, dict) and condition and all(
        key.startswith("$") for key in condition
    ) and not {"$size", "$in", "$nin", "$ne"} & set(condition):
        # Comme MongoDB : « variants.quantity » > 0 si un élément le satisfait.
        return any(_matches_condition(item, condition) for item in value)
    if isinstance(condition, dict) and condition and all(key.startswith("$") for key in condition):
        for op, expected in condition.items():
            if op == "$exists":
                if (value is not _MISSING) != bool(expected):
                    return False
            elif op == "$gt":
                if value is _MISSING or value is None or not value > expected:
                    return False
            elif op == "$gte":
                if value is _MISSING or value is None or not value >= expected:
                    return False
            elif op == "$lt":
                if value is _MISSING or value is None or not value < expected:
                    return False
            elif op == "$lte":
                if value is _MISSING or value is None or not value <= expected:
                    return False
            elif op == "$in":
                # Comme MongoDB : un champ tableau correspond si l'un de ses éléments est listé.
                if value is _MISSING or (value not in expected and not (isinstance(value, list) and any(item in expected for item in value))):
                    return False
            elif op == "$nin":
                if value is not _MISSING and (value in expected or (
                        isinstance(value, list) and any(item in expected for item in value))):
                    return False
            elif op == "$regex":
                flags = re.IGNORECASE if "i" in str(condition.get("$options", "")) else 0
                if not isinstance(value, str) or not re.search(expected, value, flags):
                    return False
            elif op == "$options":
                continue
            elif op == "$size":
                if not isinstance(value, list) or len(value) != expected:
                    return False
            elif op == "$ne":
                if value is not _MISSING and (value == expected or (
                        isinstance(value, list) and expected in value)):
                    return False
            else:
                raise NotImplementedError(op)
        return True
    if isinstance(value, list) and not isinstance(condition, list):
        return condition in value
    if condition is None:
        # Comme MongoDB : null correspond aussi à un champ absent.
        return value is _MISSING or value is None
    return value is not _MISSING and value == condition


def matches(doc, query):
    for key, condition in query.items():
        if key == "$or":
            if not any(matches(doc, option) for option in condition):
                return False
        elif key == "$and":
            if not all(matches(doc, option) for option in condition):
                return False
        elif key.startswith("$"):
            raise NotImplementedError(key)
        elif not _matches_condition(_get(doc, key), condition):
            return False
    return True


def _positional_index(items, field, query):
    """Index visé par « variants.$.quantity » : l'élément qui satisfait la requête."""
    if not query:
        raise NotImplementedError("opérateur positionnel sans requête")
    elem_match = (query.get(field) or {}).get("$elemMatch") if isinstance(query.get(field), dict) else None
    for index, item in enumerate(items):
        if not isinstance(item, dict):
            continue
        if elem_match and matches(item, elem_match):
            return index
        dotted = {
            key[len(field) + 1:]: condition
            for key, condition in query.items()
            if key.startswith(field + ".")
        }
        if dotted and matches(item, dotted):
            return index
    raise NotImplementedError("opérateur positionnel sans élément correspondant")


def _resolve_path(doc, path, query):
    parts = path.split(".")
    resolved = []
    current = doc
    for position, part in enumerate(parts):
        if part == "$":
            field = ".".join(parts[:position])
            index = _positional_index(current, field, query)
            resolved.append(str(index))
            current = current[index]
            continue
        resolved.append(part)
        if isinstance(current, list) and part.isdigit():
            current = current[int(part)]
        elif isinstance(current, dict):
            current = current.get(part)
        else:
            current = None
    return ".".join(resolved)


def _set_path(doc, path, value, query=None):
    # Comme MongoDB : « a.b » écrit le champ b du sous-document a, créé au besoin.
    path = _resolve_path(doc, path, query)
    *parents, last = path.split(".")
    for part in parents:
        if isinstance(doc, list) and part.isdigit():
            doc = doc[int(part)]
            continue
        if not isinstance(doc.get(part), (dict, list)):
            doc[part] = {}
        doc = doc[part]
    if isinstance(doc, list) and last.isdigit():
        doc[int(last)] = value
    else:
        doc[last] = value


def _unset_path(doc, path):
    *parents, last = path.split(".")
    for part in parents:
        doc = doc.get(part)
        if not isinstance(doc, dict):
            return
    doc.pop(last, None)


def _apply_update(doc, update, inserting, query=None):
    for op, fields in update.items():
        if op == "$set":
            for key, value in fields.items():
                _set_path(doc, key, copy.deepcopy(value), query)
        elif op == "$setOnInsert":
            if inserting:
                for key, value in fields.items():
                    doc[key] = copy.deepcopy(value)
        elif op == "$unset":
            for key in fields:
                _unset_path(doc, key)
        elif op == "$inc":
            for key, value in fields.items():
                resolved = _resolve_path(doc, key, query)
                current = _get(doc, resolved)
                _set_path(doc, resolved, (0 if current is _MISSING or current is None else current) + value, query)
        elif op == "$addToSet":
            for key, value in fields.items():
                current = _get(doc, key)
                values = [] if current is _MISSING or current is None else list(current)
                if value not in values:
                    values.append(copy.deepcopy(value))
                _set_path(doc, key, values, query)
        elif op == "$pull":
            for key, value in fields.items():
                current = _get(doc, key)
                values = [] if current is _MISSING or current is None else [
                    item for item in current if item != value]
                _set_path(doc, key, values, query)
        elif op == "$push":
            for key, value in fields.items():
                current = _get(doc, key)
                values = [] if current is _MISSING or current is None else list(current)
                values.append(copy.deepcopy(value))
                _set_path(doc, key, values, query)
        else:
            raise NotImplementedError(op)


def _project(doc, projection):
    if doc is None:
        return None
    result = copy.deepcopy(doc)
    if not projection:
        return result
    included = {key for key, value in projection.items() if value and key != "_id"}
    if included or (len(projection) == 1 and projection.get("_id")):
        projected = {key: result[key] for key in included if key in result}
        if projection.get("_id", 1) and "_id" in result:
            projected["_id"] = result["_id"]
        return projected
    for key, value in projection.items():
        if not value:
            result.pop(key, None)
    return result


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    def sort(self, key, direction=1):
        self._docs.sort(key=lambda doc: doc.get(key), reverse=direction < 0)
        return self

    def skip(self, count):
        self._docs = self._docs[count:]
        return self

    def limit(self, count):
        self._docs = self._docs[:count]
        return self

    async def to_list(self, length=None):
        return self._docs if length is None else self._docs[:length]


class FakeCollection:
    def __init__(self):
        self.docs = []
        self.unique_indexes = []

    def _find_index(self, query):
        for index, doc in enumerate(self.docs):
            if matches(doc, query):
                return index
        return None

    def _check_unique(self, candidate, ignore=None):
        indexes = [(("_id",), False)]
        for item in self.unique_indexes:
            indexes.append(item if isinstance(item, tuple) and len(item) == 2 and isinstance(item[1], bool) else (item, False))
        for fields, sparse in indexes:
            key = tuple(candidate.get(field, _MISSING) for field in fields)
            if _MISSING in key or (sparse and None in key):
                continue
            for doc in self.docs:
                if doc is not ignore and tuple(doc.get(field, _MISSING) for field in fields) == key:
                    raise DuplicateKeyError(f"duplicate key {fields}")

    async def create_index(self, keys, unique=False, sparse=False, **_kwargs):
        if unique:
            fields = tuple(key for key, _direction in keys) if isinstance(keys, list) else (keys,)
            self.unique_indexes.append((fields, bool(sparse)))
        return "index"

    async def insert_one(self, doc):
        doc = copy.deepcopy(doc)
        self._check_unique(doc)
        self.docs.append(doc)
        return SimpleNamespace(inserted_id=doc.get("_id"))

    async def insert_many(self, docs, ordered=True):
        for doc in docs:
            await self.insert_one(doc)
        return SimpleNamespace(inserted_ids=[doc.get("_id") for doc in docs])

    async def count_documents(self, query):
        return sum(1 for doc in self.docs if matches(doc, query))

    async def delete_one(self, query):
        index = self._find_index(query)
        if index is None:
            return SimpleNamespace(deleted_count=0)
        del self.docs[index]
        return SimpleNamespace(deleted_count=1)

    async def delete_many(self, query):
        before = len(self.docs)
        self.docs = [doc for doc in self.docs if not matches(doc, query)]
        return SimpleNamespace(deleted_count=before - len(self.docs))

    async def find_one(self, query, projection=None):
        index = self._find_index(query)
        return _project(self.docs[index], projection) if index is not None else None

    def find(self, query, projection=None):
        return FakeCursor([_project(doc, projection) for doc in self.docs if matches(doc, query)])

    async def update_one(self, query, update, upsert=False):
        index = self._find_index(query)
        if index is None:
            if not upsert:
                return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=None)
            doc = {key: value for key, value in query.items() if not key.startswith("$") and not isinstance(value, dict)}
            _apply_update(doc, update, inserting=True, query=query)
            self._check_unique(doc)
            self.docs.append(doc)
            return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=doc.get("_id"))
        before = copy.deepcopy(self.docs[index])
        candidate = copy.deepcopy(before)
        _apply_update(candidate, update, inserting=False, query=query)
        self._check_unique(candidate, ignore=self.docs[index])
        self.docs[index] = candidate
        return SimpleNamespace(matched_count=1, modified_count=int(candidate != before), upserted_id=None)

    async def update_many(self, query, update):
        matched = modified = 0
        for index, doc in enumerate(self.docs):
            if not matches(doc, query):
                continue
            candidate = copy.deepcopy(doc)
            _apply_update(candidate, update, inserting=False, query=query)
            self._check_unique(candidate, ignore=doc)
            matched += 1
            modified += int(candidate != doc)
            self.docs[index] = candidate
        return SimpleNamespace(matched_count=matched, modified_count=modified)

    async def find_one_and_update(self, query, update, return_document=ReturnDocument.BEFORE, projection=None):
        index = self._find_index(query)
        if index is None:
            return None
        before = copy.deepcopy(self.docs[index])
        candidate = copy.deepcopy(before)
        _apply_update(candidate, update, inserting=False, query=query)
        self._check_unique(candidate, ignore=self.docs[index])
        self.docs[index] = candidate
        return _project(candidate if return_document == ReturnDocument.AFTER else before, projection)


class FakeDatabase:
    def __init__(self):
        self._collections = {}

    def __getattr__(self, name):
        if name.startswith("_"):
            raise AttributeError(name)
        return self._collections.setdefault(name, FakeCollection())
