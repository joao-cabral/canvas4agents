import type { JsonSchema } from './descriptions.js'

/**
 * Checks a tool input against the small part of JSON Schema the canvas tools use (type, required,
 * enum, additionalProperties, min/max, items), for hosts that do not validate. Answers the first
 * problem as a sentence the agent can act on, or `undefined`.
 */
export function validateInput(
  schema: JsonSchema,
  input: unknown,
  path = 'input',
): string | undefined {
  const types = ([] as unknown[]).concat(schema.type ?? [])
  if (types.length && !types.some((type) => matches(type as string, input))) {
    return `${path} must be ${types.join(' or ')}.`
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(input)) {
    return `${path} must be one of ${schema.enum.map((value) => JSON.stringify(value)).join(', ')}.`
  }
  if (typeof input === 'string') {
    if (typeof schema.minLength === 'number' && input.length < schema.minLength) {
      return `${path} is too short.`
    }
    if (typeof schema.maxLength === 'number' && input.length > schema.maxLength) {
      return `${path} is longer than ${schema.maxLength} characters.`
    }
  }
  if (typeof input === 'number') {
    if (typeof schema.minimum === 'number' && input < schema.minimum) {
      return `${path} must be at least ${schema.minimum}.`
    }
    if (typeof schema.maximum === 'number' && input > schema.maximum) {
      return `${path} must be at most ${schema.maximum}.`
    }
    if (typeof schema.exclusiveMinimum === 'number' && input <= schema.exclusiveMinimum) {
      return `${path} must be more than ${schema.exclusiveMinimum}.`
    }
  }
  if (Array.isArray(input)) {
    if (typeof schema.minItems === 'number' && input.length < schema.minItems) {
      return `${path} needs at least ${schema.minItems} item(s).`
    }
    if (typeof schema.maxItems === 'number' && input.length > schema.maxItems) {
      return `${path} takes at most ${schema.maxItems} item(s).`
    }
    if (schema.items && typeof schema.items === 'object') {
      for (const [index, item] of input.entries()) {
        const problem = validateInput(schema.items as JsonSchema, item, `${path}[${index}]`)
        if (problem) return problem
      }
    }
  }
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const record = input as Record<string, unknown>
    const properties = (schema.properties ?? {}) as Record<string, JsonSchema>
    for (const key of (schema.required ?? []) as string[]) {
      if (record[key] === undefined) return `${path}.${key} is required.`
    }
    for (const [key, value] of Object.entries(record)) {
      if (value === undefined) continue
      const property = properties[key]
      if (property) {
        const problem = validateInput(property, value, `${path}.${key}`)
        if (problem) return problem
      } else if (schema.additionalProperties === false) {
        return `${path}.${key} is not a known field.`
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        const problem = validateInput(
          schema.additionalProperties as JsonSchema,
          value,
          `${path}.${key}`,
        )
        if (problem) return problem
      }
    }
  }
  return undefined
}

function matches(type: string, value: unknown): boolean {
  switch (type) {
    case 'string':
      return typeof value === 'string'
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
    case 'integer':
      return Number.isInteger(value)
    case 'boolean':
      return typeof value === 'boolean'
    case 'array':
      return Array.isArray(value)
    case 'object':
      return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    case 'null':
      return value === null
    default:
      return true
  }
}
