// A JSON file changed in place: what is added is written, and every other character stays as its author left it.
// An app's featherbase.json is written by hand, so writing it out whole would reformat it.
import { findNodeAtLocation, parseTree, type JSONPath, type Node } from 'jsonc-parser'

const WIDTH = 120

function oneLine(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(oneLine).join(', ')}]`
  if (value && typeof value === 'object')
    return `{${Object.entries(value).filter(([, v]) => v !== undefined).map(([key, v]) => `${JSON.stringify(key)}: ${oneLine(v)}`).join(', ')}}`
  return JSON.stringify(value)
}

/** A value as the app files here are written: on one line where it fits, else broken out. */
export function jsonText(value: unknown, indent = '', taken = indent.length): string {
  const line = oneLine(value)
  if (taken + line.length <= WIDTH || !value || typeof value !== 'object') return line
  const inner = `${indent}  `
  const items = Array.isArray(value)
    ? value.map((item) => `${inner}${jsonText(item, inner)}`)
    : Object.entries(value).filter(([, v]) => v !== undefined).map(([key, v]) => `${inner}${JSON.stringify(key)}: ${jsonText(v, inner, inner.length + key.length + 4)}`)
  const [open, close] = Array.isArray(value) ? '[]' : '{}'
  return `${open}\n${items.join(',\n')}\n${indent}${close}`
}

const nodeAt = (text: string, path: JSONPath): Node | undefined => {
  const root = parseTree(text)
  return root && (path.length ? findNodeAtLocation(root, path) : root)
}
const splice = (text: string, from: number, to: number, put: string) => text.slice(0, from) + put + text.slice(to)
/** The start of the line an offset is on, up to its first character. */
const indentAt = (text: string, offset: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', offset - 1) + 1))![0]

/** A new last item of a list, or a new last key of an object. `write` gives its text for an indent. */
function addTo(text: string, node: Node, write: (indent: string) => string): string {
  const last = node.children?.at(-1)
  const indent = indentAt(text, node.offset)
  if (!last) {
    const [open, close] = node.type === 'array' ? '[]' : '{}'
    return splice(text, node.offset, node.offset + node.length, `${open}\n${indent}  ${write(`${indent}  `)}\n${indent}${close}`)
  }
  const end = last.offset + last.length
  // Under the last one where that has a line of its own, else beside it.
  const ownLine = !text.slice(text.lastIndexOf('\n', last.offset - 1) + 1, last.offset).trim()
  const at = ownLine ? indentAt(text, last.offset) : `${indent}  `
  return splice(text, end, end, `,${ownLine ? `\n${at}` : ' '}${write(at)}`)
}

/** `text` with the value at `path` set: replaced where there is one, else added as the last key. */
export function put(text: string, path: JSONPath, value: unknown): string {
  const node = nodeAt(text, path)
  if (node) return splice(text, node.offset, node.offset + node.length, jsonText(value, indentAt(text, node.offset)))
  const key = path.at(-1)!
  const parent = nodeAt(text, path.slice(0, -1))
  if (!parent) return put(text, path.slice(0, -1), { [key]: value })
  return addTo(text, parent, (indent) => `${JSON.stringify(key)}: ${jsonText(value, indent, indent.length + String(key).length + 4)}`)
}

/** `text` with `value` added to the end of the list at `path`, which is made where there is none. */
export function append(text: string, path: JSONPath, value: unknown): string {
  const node = nodeAt(text, path)
  return node ? addTo(text, node, (indent) => jsonText(value, indent)) : put(text, path, [value])
}
