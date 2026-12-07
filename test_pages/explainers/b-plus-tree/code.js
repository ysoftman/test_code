/*
 * 코드 창에 보여 줄 bplustree.py. 그대로 Python 으로 돌아가고, 화면의 트리 모양 · 찾기 · 범위 검색 결과와 같은 값이 나온다
 * (검증: 이 배열을 파일로 써서 돌린 결과를 model.js 의 결과와 대조한다).
 * 줄은 side 폭에 맞춰 반각 41자 안팎으로 끊었다. stage.js 는 줄 번호를 직접 적지 않고 lineOf(글자) 로 찾는다.
 * split 의 2 와 3 은 "node 당 key 최대 3개" 일 때의 자리다: 앞의 key 2개(자식은 3개)를 남긴다.
 */
export const CODE = [
	"from bisect import bisect_right, insort",
	"MAX = 3  # node 당 key 최대 3개",
	"class Node:",
	"    def __init__(self, leaf=True):",
	"        self.leaf, self.keys = leaf, []",
	"        self.kids, self.next = [], None",
	"def find_leaf(node, key, path):",
	"    while not node.leaf:",
	"        path.append(node)",
	"        i = bisect_right(node.keys, key)",
	"        node = node.kids[i]",
	"    return node",
	"def find(root, key):",
	"    leaf = find_leaf(root, key, [])",
	"    return key in leaf.keys",
	"def insert(root, key):",
	"    path = []",
	"    node = find_leaf(root, key, path)",
	"    insort(node.keys, key)",
	"    while len(node.keys) > MAX:",
	"        up, right = split(node)",
	"        if not path:  # root split",
	"            root = Node(leaf=False)",
	"            root.kids = [node]",
	"            path = [root]",
	"        parent = path.pop()",
	"        i = parent.kids.index(node)",
	"        parent.keys.insert(i, up)",
	"        parent.kids.insert(i + 1, right)",
	"        node = parent",
	"    return root",
	"def split(node):",
	"    right = Node(node.leaf)",
	"    right.keys = node.keys[2:]",
	"    del node.keys[2:]",
	"    if node.leaf:  # 첫 key 를 복사해 올린다",
	"        up = right.keys[0]",
	"        right.next = node.next",
	"        node.next = right",
	"    else:  # 셋째 key 를 옮겨 올린다",
	"        up = right.keys.pop(0)",
	"        right.kids = node.kids[3:]",
	"        del node.kids[3:]",
	"    return up, right",
	"def scan(root, lo, hi):",
	"    leaf = find_leaf(root, lo, [])",
	"    out = []",
	"    while leaf:",
	"        for k in leaf.keys:",
	"            if k > hi:",
	"                return out",
	"            if k >= lo:",
	"                out.append(k)",
	"        leaf = leaf.next",
	"    return out",
];

// 줄 번호(0부터)를 글자로 찾는다. 같은 글자가 여러 줄에 있으면 nth 번째(0부터)를 고른다
export function lineOf(text, nth = 0) {
	let seen = 0;
	for (let i = 0; i < CODE.length; i++) {
		if (!CODE[i].includes(text)) continue;
		if (seen === nth) return i;
		seen++;
	}
	throw new Error(`코드에 없는 줄: ${text}`);
}

// 함수 하나가 차지하는 줄 범위 [첫 줄, 끝 줄]. 다음 def · class 앞까지다
export function blockOf(name) {
	const start = CODE.findIndex(
		(l) => l.startsWith(`def ${name}(`) || l.startsWith(`class ${name}`),
	);
	if (start < 0) throw new Error(`코드에 없는 블록: ${name}`);
	let end = start;
	while (end + 1 < CODE.length && /^\s/.test(CODE[end + 1])) end++;
	return [start, end];
}
