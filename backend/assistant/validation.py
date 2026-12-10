"""
Check a model's tool arguments against the tool's JSON schema before running it.

The model's output is untrusted input like any other request body. A small
validator for the subset of JSON Schema our tools use (types, enums, ranges,
lengths, required keys, no unknown keys) keeps bad calls from ever reaching
the database, and the error text tells the model exactly what to fix.
"""

TYPE_CHECKS = {
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "string": lambda v: isinstance(v, str),
    "boolean": lambda v: isinstance(v, bool),
    "array": lambda v: isinstance(v, list),
    "object": lambda v: isinstance(v, dict),
}


def _check(name: str, value, schema: dict) -> str | None:
    expected = schema.get("type")
    if expected and not TYPE_CHECKS[expected](value):
        return f"'{name}' must be {'an' if expected[0] in 'aeiou' else 'a'} {expected}, got {type(value).__name__}"
    if "enum" in schema and value not in schema["enum"]:
        return f"'{name}' must be one of: {', '.join(map(str, schema['enum']))}"
    if "minimum" in schema and value < schema["minimum"]:
        return f"'{name}' must be at least {schema['minimum']}"
    if "maximum" in schema and value > schema["maximum"]:
        return f"'{name}' must be at most {schema['maximum']}"
    if "minLength" in schema and len(value.strip()) < schema["minLength"]:
        return f"'{name}' must not be empty"
    if "maxLength" in schema and len(value) > schema["maxLength"]:
        return f"'{name}' must be at most {schema['maxLength']} characters"
    if expected == "array":
        if "minItems" in schema and len(value) < schema["minItems"]:
            return f"'{name}' needs at least {schema['minItems']} items"
        if "maxItems" in schema and len(value) > schema["maxItems"]:
            return f"'{name}' allows at most {schema['maxItems']} items"
        for i, item in enumerate(value):
            error = _check(f"{name}[{i}]", item, schema.get("items", {}))
            if error:
                return error
    if expected == "object" and "properties" in schema:
        problems = validate_arguments(schema, value)
        if problems:
            return f"'{name}': {problems[0]}"
    return None


def validate_arguments(schema: dict, args: dict) -> list[str]:
    """Return a list of problems; empty means the arguments are valid."""
    properties = schema.get("properties", {})
    problems = [f"missing required argument '{r}'" for r in schema.get("required", []) if r not in args]
    problems += [f"unknown argument '{k}'" for k in args if k not in properties]
    for key, value in args.items():
        if key in properties:
            error = _check(key, value, properties[key])
            if error:
                problems.append(error)
    return problems
