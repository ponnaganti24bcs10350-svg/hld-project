/**
 * FNV-1a 32-bit hash function.
 * Returns an unsigned 32-bit integer.
 */
export function fnv1a(str) {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    // Multiply by FNV prime 16777619
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return hash >>> 0;
}

export class ConsistentHashRing {
  constructor(nodes = [], vnodesPerNode = 20) {
    this.vnodesPerNode = vnodesPerNode;
    this.ring = []; // Array of { hash, node }
    this.nodes = new Set();

    for (const node of nodes) {
      this.addNode(node);
    }
  }

  /**
   * Adds a physical node and its virtual nodes to the ring.
   */
  addNode(node) {
    if (this.nodes.has(node)) return;
    this.nodes.add(node);

    for (let i = 0; i < this.vnodesPerNode; i++) {
      const vnodeName = `${node}#${i}`;
      const hash = fnv1a(vnodeName);
      this.ring.push({ hash, node });
    }

    // Keep the ring sorted by hash for binary search lookup
    this.ring.sort((a, b) => a.hash - b.hash);
  }

  /**
   * Removes a physical node and its virtual nodes from the ring.
   */
  removeNode(node) {
    if (!this.nodes.has(node)) return;
    this.nodes.delete(node);

    this.ring = this.ring.filter(item => item.node !== node);
  }

  /**
   * Finds the physical node assigned to the given key (prefix).
   */
  getNode(key) {
    if (this.ring.length === 0) {
      return null;
    }

    const hash = fnv1a(key);
    
    // Binary search to find the first node on the ring with hash >= key's hash
    let low = 0;
    let high = this.ring.length - 1;
    let index = 0; // Wrap around to index 0 by default

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      if (this.ring[mid].hash >= hash) {
        index = mid;
        high = mid - 1; // Look for a smaller match
      } else {
        low = mid + 1;
      }
    }

    return this.ring[index].node;
  }

  /**
   * Returns metadata for debugging and visualization.
   */
  getRingDebugInfo() {
    return {
      totalVnodes: this.ring.length,
      nodes: Array.from(this.nodes),
      // Map ring to simple representation
      ringMap: this.ring.map(item => ({
        hash: item.hash,
        node: item.node,
        angle: (item.hash / 0xffffffff) * 360 // Angle on circular representation [0, 360]
      }))
    };
  }
}
