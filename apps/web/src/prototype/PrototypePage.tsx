// #2034: a prototype of a platform screen, drawn in the Admin's own frame. Each file of src/prototypes is one: its
// default export is the screen, at /featherbase/admin/prototype/<its file name>. Development only (router.tsx): a
// production build holds neither this file nor a prototype.
import { useEffect, useState, type ComponentType } from 'react'
import { ProblemPage, PrototypeFrame } from '@featherbase/ui-kit'

const pages = import.meta.glob<{ default: ComponentType }>('../prototypes/*.tsx')
const fileOf = (name: string) => `../prototypes/${name}.tsx`
/** The prototypes this checkout has, by name. */
export const prototypeNames = Object.keys(pages).map((file) => file.slice('../prototypes/'.length, -'.tsx'.length)).sort()

export default function PrototypePage({ name }: { name: string }) {
  const [Screen, setScreen] = useState<ComponentType | null>(null)
  const load = pages[fileOf(name)]
  useEffect(() => {
    setScreen(null)
    void load?.().then((module) => setScreen(() => module.default))
  }, [load])
  if (!load) {
    return <ProblemPage kind="not-found" title={`No prototype named ${name}`} action={null}
      body={prototypeNames.length ? `This checkout has: ${prototypeNames.join(', ')}.` : 'This checkout has none. A prototype is a file in apps/web/src/prototypes.'} />
  }
  return Screen ? <PrototypeFrame name={name}><Screen /></PrototypeFrame> : null
}
