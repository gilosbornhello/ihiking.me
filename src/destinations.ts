// Places with several walks that can be compared on one map. The order is the order
// shown. A short name is cut from the title of its route and never claims more than it.
export type Choice = { id: string; name: string }
export type Destination = {
  name: string
  // What people call the place, for the search. Never the name of one route.
  words: string[]
  choices: Choice[]
  // Two routes from one start, shown together without asking.
  paired?: boolean
}
export const destinations: Destination[] = [
  {
    name: '杭州 · 西湖群山',
    words: ['西湖群山', '杭州西湖群山'],
    choices: [
      { id: 'west-lake', name: '五云山经十里琅珰' },
      { id: 'fengzhe', name: '老和山游步道' },
      { id: 'west-lake-heart', name: '宝石山葛岭段' },
      { id: 'biaoyi', name: '凤凰山段' },
    ],
  },
  {
    name: '八都岕',
    words: [],
    choices: [
      { id: 'badu-wulong', name: '乌龙古道' },
      { id: 'badu-ginkgo', name: '银杏长廊' },
    ],
    paired: true,
  },
]
export const destinationOf = (id: string) =>
  destinations.find((d) => d.choices.some((c) => c.id === id))
export const choicesOf = (id: string) => destinationOf(id)?.choices ?? []
