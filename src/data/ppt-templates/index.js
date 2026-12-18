import street from './street.js'
import park from './park.js'
import campus from './campus.js'
import brief from './brief.js'

export const pptTemplates = [street, park, campus, brief]

export function getTemplate(id) {
  return pptTemplates.find((t) => t.id === id) || pptTemplates[0]
}
