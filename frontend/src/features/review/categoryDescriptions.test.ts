import { describe, expect, it } from 'vitest'
import categories from '../../../../config/categories.json'
import contract from '../../../../docs/a2a-contract.md?raw'

/** The rows of the contract's taxonomy table: category to meaning. */
function contractMeanings(): Record<string, string> {
  const taxonomy = contract.split('\n## Taxonomy\n')[1].split('\n## ')[0]
  const rows = [...taxonomy.matchAll(/^\| `([a-z]+)` \| (.+) \|$/gm)]
  return Object.fromEntries(rows.map(([, category, meaning]) => [category, meaning]))
}

describe('category descriptions', () => {
  // A group is this agent's own way of counting categories, so the contract has no row for it.
  it('the English ones are the taxonomy table of the A2A contract, word for word', () => {
    const meanings = contractMeanings()
    expect(Object.keys(meanings)).toHaveLength(14)
    const english = Object.fromEntries(
      Object.entries(categories)
        .filter(([, entry]) => !('members' in entry))
        .map(([key, texts]) => [key, texts.en.description]),
    )
    expect(english).toEqual(meanings)
  })
})
