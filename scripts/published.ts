// The station numbers that are already in shared links, as they were in V4. Number N of
// an old link is the Nth id in data/stations.json, so the first ids there must stay
// what they are. Never change a line here. After stations were added and published, add
// another line for the route with the larger count.
// The first digest is of the ids in order. The second, for photos kept on this site, is
// of what is said about them: title, author, year, licence and source. Correcting one of
// those is the only reason to renew it.
// Only the build reads this file. It never reaches the browser.
export const published: [route: string, kind: 'real' | '360', count: number, ids: string, credits?: string][] = [
  ['jiuxi', 'real', 10, '56166e5691051df7', 'af27a2fc59cc8a80'],
  ['jiuxi', '360', 4, 'b8d6f40e13e59389'],
  ['xiongying', 'real', 12, 'ba579bd51e7b4a21', 'a772353378c9accf'],
  ['xiongying', '360', 9, '41c6ed4a6c570dfd'],
  ['badu-wulong', '360', 4, '556ba71176888d25'],
  ['badu-ginkgo', '360', 4, '556ba71176888d25'],
  ['maclehose', 'real', 5, '284e5985b683817d', '0a0fb3e5f7ad1c13'],
  ['wugong', 'real', 2, '8e27ca8273862049', '86533418184820d2'],
  ['changping', 'real', 7, 'd1b06b9097b262d9', '0468a01010c05139'],
  ['huangshan', 'real', 7, 'e6523d2fad804d1c', '315d5e617ef3bc16'],
  ['taishan', 'real', 5, '516220bcc81f3c0f', 'b0b569fd813386c7'],
  ['west-lake', 'real', 5, '6596f41f93543133', '92ecf2668d3c7774'],
  ['wufengshan', 'real', 2, '750a9a3114c1aa72', '8e50e6ede0627258'],
  ['sheshan', 'real', 3, '9827283eec14d21b', '84476a46cf4f7e37'],
  ['taizijian', 'real', 1, '44e334161128955c', 'e8c6c001603bb7b5'],
  ['huishan', 'real', 6, '30ffb69308485b0b', '8e4f6a8ccf9c053b'],
  ['junzhang', 'real', 1, '7bd2ccef54b04125', '2ed33f398838b221'],
  ['qingshanhu', 'real', 1, '723a554dd7b18f0c', 'a6d560e5ce0e029e'],
  ['west-lake-heart', 'real', 5, '9ca3f2d85b13d198', '51c3afd795c9c787'],
  ['biaoyi', 'real', 5, 'd980eefcb215c3fa', '1190fa21a0804bdb'],
  ['fengzhe', 'real', 5, '3098304ccd63c897', 'a7fdb4e4bc30d5d2'],
  ['qingliangfeng', 'real', 1, '58b7f618be66c3a0', 'ace872f343de576c'],
  ['huishan-flower', 'real', 6, '3f742374c445518c', '951effd89b6b8a3a'],
  ['huashanbone', 'real', 3, '6f8e8694f8abe9ae', '7798d5b026b62005'],
  ['fuji', 'real', 5, '7974103d3500b6af', '92ad0d00d9d0168f'],
  ['mont-blanc', 'real', 7, '61ae6f439ba33f9c', 'fb2ca0cc918c9762'],
  ['yosemite', 'real', 5, 'fbff0aa05afb061e', '3db91756236605a1'],
  ['preikestolen', 'real', 7, '57af576955991055', '6f1492a9f0b32353'],
  ['plan-aiguille', 'real', 13, '7a28c58824685a01', '3170be5f5e0e9968'],
]
