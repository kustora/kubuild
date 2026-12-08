import { describe, it, expect } from 'vitest';
import {
  createBlankDocument,
  validateDocument,
  findNodeById,
  insertNode,
  moveNode,
  updateProps,
  updateStyle,
  updateActions,
  removeNode,
  duplicateNode,
  wrapNodeIntoFrame,
  ungroupNodeFrame,
  replaceNode,
  findNodeLocation,
  isDescendantOf,
  getNavigationTarget,
  getAncestorChain,
  getParentNodeId,
  getNodeAncestors,
  HistoryEngine,
  DocumentHistoryManager,
  DEFAULT_MAX_HISTORY,
  migrateDocument,
  canMigrate,
  getMigrationPath,
  MigrationRegistry,
  ComponentRegistryLike,
} from '../src/index';
import { PageDocument, Node } from '@kubuild/schema';

describe('STORA-011: Document Validator and Error Diagnostics', () => {
  const mockRegistry: ComponentRegistryLike = {
    has(type: string) {
      return ['page', 'section', 'container', 'heading', 'text', 'image', 'button'].includes(type);
    },
    get(type: string) {
      if (type === 'page') {
        return { type: 'page', acceptsChildren: true, allowedChildren: ['section', 'container'] };
      }
      if (type === 'section') {
        return { type: 'section', acceptsChildren: true, allowedChildren: ['container', 'heading', 'text', 'button', 'image'] };
      }
      if (type === 'container') {
        return { type: 'container', acceptsChildren: true, allowedChildren: ['heading', 'text', 'button', 'image'] };
      }
      if (['heading', 'text', 'image', 'button'].includes(type)) {
        return { type, acceptsChildren: false };
      }
      return undefined;
    },
  };

  describe('Acceptance Criteria 1: Valid document produces success without input mutation', () => {
    it('returns success for a valid document without modifying input', () => {
      const originalDoc = createBlankDocument('Home Page');
      const clonedSnapshot = JSON.parse(JSON.stringify(originalDoc));

      const result = validateDocument(originalDoc);

      expect(result.valid).toBe(true);
      expect(result.success).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.data?.schema).toBe('stora.page');
      // Ensure input was not mutated
      expect(originalDoc).toEqual(clonedSnapshot);
    });
  });

  describe('Acceptance Criteria 2 & 4: Error Diagnostics with Code, Message, and JSON Path for all error classes', () => {
    it('Error Class 1: GLOBAL_SCHEMA_INVALID (missing or invalid schema/version/document)', () => {
      const invalidSchemaDoc = {
        schema: 'wrong.schema',
        version: '',
      };
      const result = validateDocument(invalidSchemaDoc);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);

      const schemaError = result.errors.find((e) => e.path === '/schema');
      expect(schemaError?.code).toBe('GLOBAL_SCHEMA_INVALID');
      expect(schemaError?.message).toContain('Expected "stora.page"');

      const versionError = result.errors.find((e) => e.path === '/version');
      expect(versionError?.code).toBe('GLOBAL_SCHEMA_INVALID');
      expect(versionError?.message).toContain('version');

      const docError = result.errors.find((e) => e.path === '/document');
      expect(docError?.code).toBe('GLOBAL_SCHEMA_INVALID');
    });

    it('Error Class 2: ROOT_NODE_INVALID (root node type is not "page")', () => {
      const docWithWrongRoot = {
        schema: 'stora.page',
        version: '1.0.0',
        document: {
          id: 'root-box',
          type: 'container',
          children: [],
        },
      };
      const result = validateDocument(docWithWrongRoot);
      expect(result.valid).toBe(false);
      const rootError = result.errors.find((e) => e.path === '/document/type');
      expect(rootError?.code).toBe('ROOT_NODE_INVALID');
      expect(rootError?.message).toContain('Root node type must be "page"');
      expect(rootError?.nodeId).toBe('root-box');
    });

    it('Error Class 3: NODE_SHAPE_INVALID (missing id or invalid type/children/props/styles)', () => {
      const malformedDoc = {
        schema: 'stora.page',
        version: '1.0.0',
        document: {
          id: '',
          type: 'page',
          children: [
            {
              id: 'node-1',
              type: '',
              children: 'not-an-array' as unknown as Node[],
            },
          ],
        },
      };
      const result = validateDocument(malformedDoc);
      expect(result.valid).toBe(false);

      const rootIdError = result.errors.find((e) => e.path === '/document/id');
      expect(rootIdError?.code).toBe('NODE_SHAPE_INVALID');

      const childTypeError = result.errors.find((e) => e.path === '/document/children/0/type');
      expect(childTypeError?.code).toBe('NODE_SHAPE_INVALID');

      const childrenShapeError = result.errors.find((e) => e.path === '/document/children/0/children');
      expect(childrenShapeError?.code).toBe('NODE_SHAPE_INVALID');
    });

    it('Error Class 4: DUPLICATE_NODE_ID (duplicate id across tree is rejected with JSON path)', () => {
      const docWithDuplicates = {
        schema: 'stora.page',
        version: '1.0.0',
        document: {
          id: 'root-page',
          type: 'page',
          children: [
            {
              id: 'dup-id',
              type: 'section',
              children: [],
            },
            {
              id: 'dup-id',
              type: 'section',
              children: [],
            },
          ],
        },
      };
      const result = validateDocument(docWithDuplicates);
      expect(result.valid).toBe(false);
      const dupError = result.errors.find((e) => e.code === 'DUPLICATE_NODE_ID');
      expect(dupError).toBeDefined();
      expect(dupError?.path).toBe('/document/children/1/id');
      expect(dupError?.nodeId).toBe('dup-id');
      expect(dupError?.message).toContain('Duplicate node ID "dup-id"');
    });

    it('Error Class 5: TREE_CYCLE_DETECTED (circular references in node tree are rejected)', () => {
      const cycleChild: Record<string, unknown> = {
        id: 'cycle-node',
        type: 'section',
        children: [],
      };
      // Create cycle
      const cycleParent: Record<string, unknown> = {
        id: 'root-page',
        type: 'page',
        children: [cycleChild],
      };
      (cycleChild.children as unknown[]).push(cycleParent);

      const cycleDoc = {
        schema: 'stora.page',
        version: '1.0.0',
        document: cycleParent,
      };

      const result = validateDocument(cycleDoc);
      expect(result.valid).toBe(false);
      const cycleError = result.errors.find((e) => e.code === 'TREE_CYCLE_DETECTED');
      expect(cycleError).toBeDefined();
      expect(cycleError?.path).toBe('/document/children/0/children/0');
    });

    it('Error Class 6: UNKNOWN_COMPONENT_TYPE (unregistered component type is rejected)', () => {
      const docWithUnknownType = {
        schema: 'stora.page',
        version: '1.0.0',
        document: {
          id: 'root-page',
          type: 'page',
          children: [
            {
              id: 'secret-widget',
              type: 'unregistered-3d-gizmo',
              children: [],
            },
          ],
        },
      };
      const result = validateDocument(docWithUnknownType, {
        componentRegistry: mockRegistry,
        strictComponentTypes: true,
      });
      expect(result.valid).toBe(false);
      const unknownError = result.errors.find((e) => e.code === 'UNKNOWN_COMPONENT_TYPE');
      expect(unknownError).toBeDefined();
      expect(unknownError?.path).toBe('/document/children/0/type');
      expect(unknownError?.message).toContain('Unknown component type: "unregistered-3d-gizmo"');
    });

    it('Error Class 7: CHILD_POLICY_VIOLATION (leaf components with children or disallowed types)', () => {
      const docWithLeafChildren = {
        schema: 'stora.page',
        version: '1.0.0',
        document: {
          id: 'root-page',
          type: 'page',
          children: [
            {
              id: 'section-1',
              type: 'section',
              children: [
                {
                  id: 'btn-1',
                  type: 'button', // leaf component (acceptsChildren: false)
                  children: [
                    {
                      id: 'nested-text',
                      type: 'text',
                      children: [],
                    },
                  ],
                },
              ],
            },
          ],
        },
      };
      const resultLeaf = validateDocument(docWithLeafChildren, {
        componentRegistry: mockRegistry,
      });
      expect(resultLeaf.valid).toBe(false);
      const policyError = resultLeaf.errors.find((e) => e.path === '/document/children/0/children/0/children');
      expect(policyError?.code).toBe('CHILD_POLICY_VIOLATION');
      expect(policyError?.message).toContain('does not accept children');

      // Test disallowed child type
      const docWithDisallowedChild = {
        schema: 'stora.page',
        version: '1.0.0',
        document: {
          id: 'root-page',
          type: 'page',
          children: [
            {
              id: 'image-root',
              type: 'image', // not allowed directly under page (page allows section, container)
              children: [],
            },
          ],
        },
      };
      const resultDisallowed = validateDocument(docWithDisallowedChild, {
        componentRegistry: mockRegistry,
        strictChildPolicy: true,
      });
      expect(resultDisallowed.valid).toBe(false);
      const disallowedError = resultDisallowed.errors.find((e) => e.path === '/document/children/0/type');
      expect(disallowedError?.code).toBe('CHILD_POLICY_VIOLATION');
      expect(disallowedError?.message).toContain('is not allowed as a child of "page"');

      // Relaxed default child policy emits a non-blocking warning instead of error
      const resultWarning = validateDocument(docWithDisallowedChild, {
        componentRegistry: mockRegistry,
      });
      expect(resultWarning.valid).toBe(true);
      expect(resultWarning.errors).toHaveLength(0);
      const disallowedWarning = resultWarning.warnings.find((w) => w.path === '/document/children/0/type');
      expect(disallowedWarning?.code).toBe('CHILD_POLICY_VIOLATION');
      expect(disallowedWarning?.message).toContain('is not allowed as a child of "page"');
    });

    it('Error Class 8: INVALID_ASSET_REFERENCE (asset binding with empty assetId)', () => {
      const docWithBadAsset = {
        schema: 'stora.page',
        version: '1.0.0',
        document: {
          id: 'root-page',
          type: 'page',
          children: [
            {
              id: 'img-1',
              type: 'image',
              props: {
                asset: {
                  type: 'asset',
                  assetId: '', // invalid empty assetId
                },
              },
              children: [],
            },
          ],
        },
      };
      const result = validateDocument(docWithBadAsset);
      expect(result.valid).toBe(false);
      const assetError = result.errors.find((e) => e.code === 'INVALID_ASSET_REFERENCE');
      expect(assetError).toBeDefined();
      expect(assetError?.path).toBe('/document/children/0/props/asset/assetId');
    });

    it('Error Class 9: INVALID_VARIABLE_BINDING (variable binding with empty key)', () => {
      const docWithBadVar = {
        schema: 'stora.page',
        version: '1.0.0',
        document: {
          id: 'root-page',
          type: 'page',
          children: [
            {
              id: 'head-1',
              type: 'heading',
              props: {
                title: {
                  type: 'variable',
                  key: '', // invalid empty key
                },
              },
              children: [],
            },
          ],
        },
      };
      const result = validateDocument(docWithBadVar);
      expect(result.valid).toBe(false);
      const varError = result.errors.find((e) => e.code === 'INVALID_VARIABLE_BINDING');
      expect(varError).toBeDefined();
      expect(varError?.path).toBe('/document/children/0/props/title/key');
    });

    it('Error Class 10: INVALID_ACTION_BINDING (action binding with empty type)', () => {
      const docWithBadAction = {
        schema: 'stora.page',
        version: '1.0.0',
        document: {
          id: 'root-page',
          type: 'page',
          children: [
            {
              id: 'btn-1',
              type: 'button',
              props: {
                action: {
                  type: '', // invalid empty type
                  payload: { url: '/test' },
                },
              },
              children: [],
            },
          ],
        },
      };
      const result = validateDocument(docWithBadAction);
      expect(result.valid).toBe(false);
      const actionError = result.errors.find((e) => e.code === 'INVALID_ACTION_BINDING');
      expect(actionError).toBeDefined();
      expect(actionError?.path).toBe('/document/children/0/props/action/type');
    });

    it('Error Class 11: INVALID_METADATA (empty title in metadata)', () => {
      const docWithBadMeta = {
        schema: 'stora.page',
        version: '1.0.0',
        metadata: {
          title: '',
        },
        document: {
          id: 'root-page',
          type: 'page',
          children: [],
        },
      };
      const result = validateDocument(docWithBadMeta);
      expect(result.valid).toBe(false);
      const metaError = result.errors.find((e) => e.code === 'INVALID_METADATA');
      expect(metaError).toBeDefined();
      expect(metaError?.path).toBe('/metadata/title');
    });
  });

  describe('Document tree helper utilities', () => {
    it('finds node by id correctly in nested tree', () => {
      const doc = createBlankDocument();
      doc.document.children = [
        {
          id: 'section-1',
          type: 'section',
          children: [
            {
              id: 'btn-1',
              type: 'button',
              props: { label: 'Click Me' },
            },
          ],
        },
      ];

      const found = findNodeById(doc.document, 'btn-1');
      expect(found).not.toBeNull();
      expect(found?.id).toBe('btn-1');
      expect(found?.props?.label).toBe('Click Me');

      const notFound = findNodeById(doc.document, 'non-existent');
      expect(notFound).toBeNull();
    });

    it('getAncestorChain returns [] for the root node', () => {
      const doc = createBlankDocument();
      expect(getAncestorChain(doc.document, doc.document.id)).toEqual([]);
    });

    it('getAncestorChain returns [] for an unknown id', () => {
      const doc = createBlankDocument();
      expect(getAncestorChain(doc.document, 'non-existent')).toEqual([]);
    });

    it('getAncestorChain returns the direct parent for a direct child of root', () => {
      const doc = createBlankDocument();
      doc.document.children = [{ id: 'section-1', type: 'section', children: [] }];
      expect(getAncestorChain(doc.document, 'section-1')).toEqual([doc.document.id]);
    });

    it('getAncestorChain returns the full root-to-parent chain for a deeply nested node', () => {
      const doc = createBlankDocument();
      doc.document.children = [
        {
          id: 'section-1',
          type: 'section',
          children: [
            {
              id: 'container-1',
              type: 'container',
              children: [{ id: 'btn-1', type: 'button', props: { label: 'Go' } }],
            },
          ],
        },
      ];
      expect(getAncestorChain(doc.document, 'btn-1')).toEqual([doc.document.id, 'section-1', 'container-1']);
    });
  });

  describe('STORA-232: getParentNodeId and getNodeAncestors', () => {
    function nestedDoc(): PageDocument {
      const doc = createBlankDocument('Ancestor Test');
      doc.document.children = [
        {
          id: 'section-1',
          type: 'section',
          children: [
            {
              id: 'container-1',
              type: 'container',
              children: [{ id: 'btn-1', type: 'button', props: { label: 'Go' } }],
            },
            { id: 'heading-1', type: 'heading', props: { text: 'Hi' } },
          ],
        },
      ];
      return doc;
    }

    it('getParentNodeId returns the direct parent id', () => {
      const doc = nestedDoc();
      expect(getParentNodeId(doc.document, 'btn-1')).toBe('container-1');
      expect(getParentNodeId(doc.document, 'container-1')).toBe('section-1');
      expect(getParentNodeId(doc.document, 'section-1')).toBe(doc.document.id);
    });

    it('getParentNodeId returns null for the root and unknown ids', () => {
      const doc = nestedDoc();
      expect(getParentNodeId(doc.document, doc.document.id)).toBeNull();
      expect(getParentNodeId(doc.document, 'non-existent')).toBeNull();
    });

    it('getNodeAncestors returns nodes ordered root → target, including the target', () => {
      const doc = nestedDoc();
      const path = getNodeAncestors(doc.document, 'btn-1');
      expect(path.map((n) => n.id)).toEqual([doc.document.id, 'section-1', 'container-1', 'btn-1']);
      // Returns actual node references, not just ids
      expect(path[path.length - 1].type).toBe('button');
      expect(path[0].type).toBe('page');
    });

    it('getNodeAncestors returns just the root for the root itself', () => {
      const doc = nestedDoc();
      const path = getNodeAncestors(doc.document, doc.document.id);
      expect(path).toHaveLength(1);
      expect(path[0].id).toBe(doc.document.id);
    });

    it('getNodeAncestors returns [] for unknown ids', () => {
      const doc = nestedDoc();
      expect(getNodeAncestors(doc.document, 'non-existent')).toEqual([]);
    });

    it('both helpers run in a single O(N) traversal on a wide tree', () => {
      // Build a tree with 1000 leaf nodes under 10 sections
      const doc = createBlankDocument('Perf Test');
      doc.document.children = Array.from({ length: 10 }, (_, s) => ({
        id: `section-${s}`,
        type: 'section',
        children: Array.from({ length: 100 }, (_, i) => ({
          id: `leaf-${s}-${i}`,
          type: 'button',
          props: { label: `L${i}` },
        })),
      }));

      const target = 'leaf-9-99';
      const parent = getParentNodeId(doc.document, target);
      expect(parent).toBe('section-9');

      const path = getNodeAncestors(doc.document, target);
      expect(path.map((n) => n.id)).toEqual([doc.document.id, 'section-9', target]);
    });
  });
});

describe('STORA-012: Immutable Command Engine', () => {
  const createSampleDoc = (): PageDocument => {
    const doc = createBlankDocument('Test Page');
    doc.document.children = [
      {
        id: 'section-1',
        type: 'section',
        styles: { base: { padding: '20px' } },
        children: [
          {
            id: 'container-1',
            type: 'container',
            children: [
              {
                id: 'heading-1',
                type: 'heading',
                props: { title: 'Initial Title' },
                styles: { base: { color: '#000000' } },
                children: [],
              },
              {
                id: 'button-1',
                type: 'button',
                props: { label: 'Click Me' },
                styles: { base: { backgroundColor: '#blue' } },
                children: [],
              },
            ],
          },
        ],
      },
      {
        id: 'section-2',
        type: 'section',
        children: [],
      },
    ];
    return doc;
  };

  describe('Acceptance Criteria 1: Six commands available via public API', () => {
    it('exports all six commands as callable functions', () => {
      expect(typeof insertNode).toBe('function');
      expect(typeof moveNode).toBe('function');
      expect(typeof updateProps).toBe('function');
      expect(typeof updateStyle).toBe('function');
      expect(typeof removeNode).toBe('function');
      expect(typeof duplicateNode).toBe('function');
      expect(typeof replaceNode).toBe('function');
    });
  });

  describe('Acceptance Criteria 4: Input document immutability across all commands', () => {
    it('does not mutate input document when executing commands', () => {
      const doc = createSampleDoc();
      const snapshot = JSON.parse(JSON.stringify(doc));

      // Execute insert
      insertNode(doc, {
        parentId: 'container-1',
        node: { id: 'text-1', type: 'text', props: { text: 'Hello' } },
      });
      expect(doc).toEqual(snapshot);

      // Execute move
      moveNode(doc, {
        nodeId: 'button-1',
        targetParentId: 'section-2',
      });
      expect(doc).toEqual(snapshot);

      // Execute updateProps
      updateProps(doc, {
        nodeId: 'heading-1',
        props: { title: 'Updated Title' },
      });
      expect(doc).toEqual(snapshot);

      // Execute updateStyle
      updateStyle(doc, {
        nodeId: 'heading-1',
        styles: { color: '#ffffff' },
        breakpoint: 'base',
      });
      expect(doc).toEqual(snapshot);

      // Execute removeNode
      removeNode(doc, {
        nodeId: 'heading-1',
      });
      expect(doc).toEqual(snapshot);

      // Execute duplicateNode
      duplicateNode(doc, {
        nodeId: 'container-1',
      });
      expect(doc).toEqual(snapshot);
    });
  });

  describe('Command: insertNode', () => {
    it('inserts a node into target parent at specified or default index and emits NODE_INSERTED event', () => {
      const doc = createSampleDoc();
      const newNode: Node = {
        id: 'badge-1',
        type: 'badge',
        props: { label: 'New' },
        children: [],
      };

      const result = insertNode(doc, {
        parentId: 'container-1',
        node: newNode,
        index: 0,
      });

      expect(result.document).not.toBe(doc);
      expect(result.event.type).toBe('NODE_INSERTED');
      expect(result.event.nodeId).toBe('badge-1');
      expect(result.event.parentId).toBe('container-1');
      expect(result.event.index).toBe(0);

      const targetLoc = findNodeLocation(result.document.document, 'badge-1');
      expect(targetLoc?.parent?.id).toBe('container-1');
      expect(targetLoc?.index).toBe(0);
      expect(targetLoc?.node.props?.label).toBe('New');
    });

    it('rejects insertion with duplicate node ID', () => {
      const doc = createSampleDoc();
      const duplicateNodeItem: Node = {
        id: 'heading-1', // Already exists in doc
        type: 'heading',
        children: [],
      };

      expect(() => {
        insertNode(doc, {
          parentId: 'section-2',
          node: duplicateNodeItem,
        });
      }).toThrow(/Duplicate node ID "heading-1"/);
    });

    it('rejects insertion when parent node is not found', () => {
      const doc = createSampleDoc();
      expect(() => {
        insertNode(doc, {
          parentId: 'non-existent-parent',
          node: { id: 'new-node', type: 'text' },
        });
      }).toThrow(/Target parent node with ID "non-existent-parent" not found/);
    });
  });

  describe('Command: moveNode & Acceptance Criteria 2 (descendant check)', () => {
    it('moves node to a different parent with accurate NODE_MOVED event', () => {
      const doc = createSampleDoc();
      const result = moveNode(doc, {
        nodeId: 'button-1',
        targetParentId: 'section-2',
        index: 0,
      });

      expect(result.event.type).toBe('NODE_MOVED');
      expect(result.event.nodeId).toBe('button-1');
      expect(result.event.parentId).toBe('section-2');
      expect(result.event.previousParentId).toBe('container-1');
      expect(result.event.index).toBe(0);
      expect(result.event.previousIndex).toBe(1);

      const oldParentLoc = findNodeLocation(result.document.document, 'container-1');
      expect(oldParentLoc?.node.children?.map((c) => c.id)).toEqual(['heading-1']);

      const newParentLoc = findNodeLocation(result.document.document, 'section-2');
      expect(newParentLoc?.node.children?.map((c) => c.id)).toEqual(['button-1']);
    });

    it('reorders node within the same parent', () => {
      const doc = createSampleDoc();
      const result = moveNode(doc, {
        nodeId: 'button-1',
        targetParentId: 'container-1',
        index: 0,
      });

      expect(result.event.previousParentId).toBe('container-1');
      expect(result.event.parentId).toBe('container-1');

      const containerLoc = findNodeLocation(result.document.document, 'container-1');
      expect(containerLoc?.node.children?.map((c) => c.id)).toEqual(['button-1', 'heading-1']);
    });

    it('prevents moving a node into itself or its own descendant tree (Acceptance Criteria 2)', () => {
      const doc = createSampleDoc();

      // Trying to move section-1 into its child container-1
      expect(() => {
        moveNode(doc, {
          nodeId: 'section-1',
          targetParentId: 'container-1',
        });
      }).toThrow(/is the node itself or a descendant/);

      // Trying to move section-1 into itself
      expect(() => {
        moveNode(doc, {
          nodeId: 'section-1',
          targetParentId: 'section-1',
        });
      }).toThrow(/is the node itself or a descendant/);
    });

    it('prevents moving the root page node', () => {
      const doc = createSampleDoc();
      expect(() => {
        moveNode(doc, {
          nodeId: 'root-page',
          targetParentId: 'section-1',
        });
      }).toThrow(/Cannot move the root page node/);
    });
  });

  describe('Command: updateProps', () => {
    it('shallow merges props by default and emits PROPS_UPDATED event', () => {
      const doc = createSampleDoc();
      const result = updateProps(doc, {
        nodeId: 'heading-1',
        props: { subtitle: 'New Subtitle', level: 2 },
      });

      expect(result.event.type).toBe('PROPS_UPDATED');
      expect(result.event.nodeId).toBe('heading-1');
      expect(result.event.payload?.previousProps).toEqual({ title: 'Initial Title' });

      const updated = findNodeById(result.document.document, 'heading-1');
      expect(updated?.props).toEqual({
        title: 'Initial Title',
        subtitle: 'New Subtitle',
        level: 2,
      });
    });

    it('replaces props when merge is false', () => {
      const doc = createSampleDoc();
      const result = updateProps(doc, {
        nodeId: 'heading-1',
        props: { onlyNewProp: 'value' },
        merge: false,
      });

      const updated = findNodeById(result.document.document, 'heading-1');
      expect(updated?.props).toEqual({ onlyNewProp: 'value' });
    });
  });

  describe('Command: updateStyle', () => {
    it('updates specific breakpoint style with merge support', () => {
      const doc = createSampleDoc();
      const result = updateStyle(doc, {
        nodeId: 'heading-1',
        breakpoint: 'base',
        styles: { fontSize: '24px' },
      });

      expect(result.event.type).toBe('STYLE_UPDATED');
      expect(result.event.nodeId).toBe('heading-1');

      const updated = findNodeById(result.document.document, 'heading-1');
      expect(updated?.styles?.base).toEqual({
        color: '#000000',
        fontSize: '24px',
      });
    });

    it('updates full responsive styles structure', () => {
      const doc = createSampleDoc();
      const result = updateStyle(doc, {
        nodeId: 'heading-1',
        styles: {
          desktop: { display: 'block' },
          mobile: { display: 'none' },
        },
      });

      const updated = findNodeById(result.document.document, 'heading-1');
      expect(updated?.styles?.base).toEqual({ color: '#000000' });
      expect(updated?.styles?.desktop).toEqual({ display: 'block' });
      expect(updated?.styles?.mobile).toEqual({ display: 'none' });
    });
  });

  describe('Command: removeNode', () => {
    it('removes target node and emits NODE_REMOVED event', () => {
      const doc = createSampleDoc();
      const result = removeNode(doc, { nodeId: 'button-1' });

      expect(result.event.type).toBe('NODE_REMOVED');
      expect(result.event.nodeId).toBe('button-1');
      expect(result.event.parentId).toBe('container-1');

      const container = findNodeById(result.document.document, 'container-1');
      expect(container?.children?.map((c) => c.id)).toEqual(['heading-1']);
      expect(findNodeById(result.document.document, 'button-1')).toBeNull();
    });

    it('prevents removing the root page node', () => {
      const doc = createSampleDoc();
      expect(() => {
        removeNode(doc, { nodeId: 'root-page' });
      }).toThrow(/Cannot remove the root page node/);
    });
  });

  describe('Command: duplicateNode & Acceptance Criteria 3 (unique IDs for entire subtree)', () => {
    it('duplicates subtree generating new unique IDs while preserving props and styles (Acceptance Criteria 3)', () => {
      const doc = createSampleDoc();
      const result = duplicateNode(doc, {
        nodeId: 'container-1',
      });

      expect(result.event.type).toBe('NODE_DUPLICATED');
      expect(result.event.parentId).toBe('section-1');
      expect(result.event.payload?.originalNodeId).toBe('container-1');

      const section = findNodeById(result.document.document, 'section-1');
      expect(section?.children?.length).toBe(2);

      const originalContainer = section?.children?.[0];
      const duplicatedContainer = section?.children?.[1];

      expect(originalContainer?.id).toBe('container-1');
      expect(duplicatedContainer?.id).toBe('container-1_copy');

      // Verify all child IDs in duplicated subtree are brand new unique IDs
      expect(duplicatedContainer?.children?.length).toBe(2);
      const dupHeading = duplicatedContainer?.children?.[0];
      const dupButton = duplicatedContainer?.children?.[1];

      expect(dupHeading?.id).toBe('heading-1_copy');
      expect(dupHeading?.type).toBe('heading');
      expect(dupHeading?.props).toEqual({ title: 'Initial Title' });
      expect(dupHeading?.styles).toEqual({ base: { color: '#000000' } });

      expect(dupButton?.id).toBe('button-1_copy');
      expect(dupButton?.type).toBe('button');
      expect(dupButton?.props).toEqual({ label: 'Click Me' });
      expect(dupButton?.styles).toEqual({ base: { backgroundColor: '#blue' } });

      // Validating duplicated document passes whole schema validation
      const validation = validateDocument(result.document);
      expect(validation.valid).toBe(true);
    });

    it('supports duplicating to a different target parent and index with custom ID generator', () => {
      const doc = createSampleDoc();
      const customIdGen = (oldId: string) => `custom_${oldId}`;

      const result = duplicateNode(doc, {
        nodeId: 'button-1',
        targetParentId: 'section-2',
        index: 0,
        idGenerator: customIdGen,
      });

      const targetSection = findNodeById(result.document.document, 'section-2');
      expect(targetSection?.children?.length).toBe(1);
      expect(targetSection?.children?.[0].id).toBe('custom_button-1');
      expect(targetSection?.children?.[0].props?.label).toBe('Click Me');
    });

    it('prevents duplicating the root page node', () => {
      const doc = createSampleDoc();
      expect(() => {
        duplicateNode(doc, { nodeId: 'root-page' });
      }).toThrow(/Cannot duplicate the root page node/);
    });
  });

  describe('Command: wrapNodeIntoFrame (STORA-105)', () => {
    it('wraps a single node into a new flex container preserving position in parent', () => {
      const doc = createSampleDoc();
      const result = wrapNodeIntoFrame(doc, { nodeId: 'heading-1' });

      expect(result.event.type).toBe('NODE_WRAPPED');
      expect(result.event.parentId).toBe('container-1');
      expect(result.event.index).toBe(0);

      const container = findNodeById(result.document.document, 'container-1');
      expect(container?.children?.length).toBe(2);
      const frameNode = container?.children?.[0];
      expect(frameNode?.type).toBe('flex');
      expect(frameNode?.styles?.base?.display).toBe('flex');
      expect(frameNode?.styles?.base?.flexDirection).toBe('column');
      expect(frameNode?.styles?.base?.gap).toBe('16px');
      expect(frameNode?.children?.length).toBe(1);
      expect(frameNode?.children?.[0].id).toBe('heading-1');
      expect(container?.children?.[1].id).toBe('button-1');
    });

    it('wraps multiple nodes into a new flex container preserving sibling order at first node index', () => {
      let doc = createSampleDoc();
      doc = insertNode(doc, {
        parentId: 'container-1',
        node: { id: 'text-1', type: 'text', props: { text: 'Subtitle' } },
        index: 1,
      }).document;

      // Container has: [heading-1, text-1, button-1]
      const result = wrapNodeIntoFrame(doc, {
        nodeIds: ['text-1', 'button-1'],
        frameId: 'action-frame',
      });

      expect(result.event.type).toBe('NODE_WRAPPED');
      expect(result.event.nodeId).toBe('action-frame');
      expect(result.event.parentId).toBe('container-1');
      expect(result.event.index).toBe(1);

      const container = findNodeById(result.document.document, 'container-1');
      expect(container?.children?.length).toBe(2);
      expect(container?.children?.[0].id).toBe('heading-1');
      expect(container?.children?.[1].id).toBe('action-frame');

      const frame = container?.children?.[1];
      expect(frame?.children?.length).toBe(2);
      expect(frame?.children?.[0].id).toBe('text-1');
      expect(frame?.children?.[1].id).toBe('button-1');
    });

    it('supports custom frameId, frameProps, and frameStyles', () => {
      const doc = createSampleDoc();
      const customStyles = {
        base: {
          display: 'flex',
          flexDirection: 'row' as const,
          gap: '24px',
          justifyContent: 'space-between',
        },
      };

      const result = wrapNodeIntoFrame(doc, {
        nodeIds: ['heading-1', 'button-1'],
        frameId: 'header-row',
        frameProps: { role: 'banner' },
        frameStyles: customStyles,
      });

      const frame = findNodeById(result.document.document, 'header-row');
      expect(frame).toBeDefined();
      expect(frame?.props?.role).toBe('banner');
      expect(frame?.styles?.base?.flexDirection).toBe('row');
      expect(frame?.styles?.base?.gap).toBe('24px');
      expect(frame?.styles?.base?.justifyContent).toBe('space-between');
    });

    it('rejects wrapping the root page node', () => {
      const doc = createSampleDoc();
      expect(() => {
        wrapNodeIntoFrame(doc, { nodeId: 'root-page' });
      }).toThrow(/Cannot wrap the root page node/);
    });

    it('rejects wrapping empty node IDs', () => {
      const doc = createSampleDoc();
      expect(() => {
        wrapNodeIntoFrame(doc, { nodeIds: [] });
      }).toThrow(/At least one node ID must be provided/);
    });

    it('rejects wrapping non-existent node ID', () => {
      const doc = createSampleDoc();
      expect(() => {
        wrapNodeIntoFrame(doc, { nodeId: 'non-existent-id' });
      }).toThrow(/not found in document/);
    });

    it('rejects wrapping nodes from different parent containers', () => {
      const doc = createSampleDoc();
      expect(() => {
        wrapNodeIntoFrame(doc, { nodeIds: ['heading-1', 'section-2'] });
      }).toThrow(/All nodes must share the same parent container/);
    });

    it('does not mutate the input document', () => {
      const doc = createSampleDoc();
      const snapshot = JSON.parse(JSON.stringify(doc));
      wrapNodeIntoFrame(doc, { nodeId: 'heading-1' });
      expect(doc).toEqual(snapshot);
    });
  });

  describe('Command: ungroupNodeFrame (STORA-106)', () => {
    it('unwraps a flex container moving all children into parent container at its position', () => {
      const doc = createSampleDoc();
      // First wrap heading-1 and button-1 into a frame
      const wrapResult = wrapNodeIntoFrame(doc, {
        nodeIds: ['heading-1', 'button-1'],
        frameId: 'my-frame',
      });

      // Now ungroup the frame
      const ungroupResult = ungroupNodeFrame(wrapResult.document, { nodeId: 'my-frame' });

      expect(ungroupResult.event.type).toBe('NODE_UNGROUPED');
      expect(ungroupResult.event.nodeId).toBe('my-frame');
      expect(ungroupResult.event.parentId).toBe('container-1');
      expect(ungroupResult.event.index).toBe(0);
      expect(ungroupResult.event.payload?.unwrappedChildIds).toEqual(['heading-1', 'button-1']);

      const container = findNodeById(ungroupResult.document.document, 'container-1');
      expect(container?.children?.length).toBe(2);
      expect(container?.children?.[0].id).toBe('heading-1');
      expect(container?.children?.[1].id).toBe('button-1');
      expect(findNodeById(ungroupResult.document.document, 'my-frame')).toBeNull();
    });

    it('handles an empty flex container by removing it cleanly', () => {
      let doc = createSampleDoc();
      // Insert empty flex container
      doc = insertNode(doc, {
        parentId: 'container-1',
        node: { id: 'empty-flex', type: 'flex', children: [] },
        index: 1,
      }).document;

      const result = ungroupNodeFrame(doc, { nodeId: 'empty-flex' });
      const container = findNodeById(result.document.document, 'container-1');
      expect(container?.children?.length).toBe(2);
      expect(container?.children?.[0].id).toBe('heading-1');
      expect(container?.children?.[1].id).toBe('button-1');
      expect(findNodeById(result.document.document, 'empty-flex')).toBeNull();
    });

    it('rejects ungrouping the root page node', () => {
      const doc = createSampleDoc();
      expect(() => {
        ungroupNodeFrame(doc, { nodeId: 'root-page' });
      }).toThrow(/Cannot ungroup the root page node/);
    });

    it('rejects ungrouping a non-flex container node', () => {
      const doc = createSampleDoc();
      expect(() => {
        ungroupNodeFrame(doc, { nodeId: 'heading-1' });
      }).toThrow(/is not a flex container/);
    });

    it('rejects ungrouping non-existent node', () => {
      const doc = createSampleDoc();
      expect(() => {
        ungroupNodeFrame(doc, { nodeId: 'unknown-node' });
      }).toThrow(/not found in document/);
    });

    it('does not mutate the input document', () => {
      const doc = createSampleDoc();
      const wrapResult = wrapNodeIntoFrame(doc, { nodeId: 'heading-1', frameId: 'test-flex' });
      const snapshot = JSON.parse(JSON.stringify(wrapResult.document));

      ungroupNodeFrame(wrapResult.document, { nodeId: 'test-flex' });
      expect(wrapResult.document).toEqual(snapshot);
    });
  });

  describe('Command: replaceNode (STORA-514: AI enhance structural apply)', () => {
    it('replaces a node subtree in place, preserving its position and id', () => {
      const doc = createSampleDoc();
      const replacement: Node = {
        id: 'heading-1',
        type: 'heading',
        props: { title: 'AI Enhanced Title' },
        styles: { base: { color: '#ffffff', fontWeight: 'bold' } },
        children: [{ id: 'heading-1-badge', type: 'text', props: { text: 'New' } }],
      };

      const result = replaceNode(doc, { nodeId: 'heading-1', node: replacement });

      expect(result.event.type).toBe('NODE_REPLACED');
      expect(result.event.nodeId).toBe('heading-1');
      expect(result.event.parentId).toBe('container-1');
      expect(result.event.index).toBe(0);

      const container = findNodeById(result.document.document, 'container-1');
      expect(container?.children?.[0]).toEqual(replacement);
      // Sibling (button-1) untouched and still at its original position.
      expect(container?.children?.[1].id).toBe('button-1');
    });

    it('rejects a replacement whose id does not match the target nodeId', () => {
      const doc = createSampleDoc();
      expect(() => {
        replaceNode(doc, {
          nodeId: 'heading-1',
          node: { id: 'something-else', type: 'heading', props: {} },
        });
      }).toThrow(/must match target node id/);
    });

    it('rejects replacing the root page node', () => {
      const doc = createSampleDoc();
      expect(() => {
        replaceNode(doc, { nodeId: 'root-page', node: { id: 'root-page', type: 'page', props: {} } });
      }).toThrow(/Cannot replace the root page node/);
    });

    it('rejects replacing a non-existent node', () => {
      const doc = createSampleDoc();
      expect(() => {
        replaceNode(doc, { nodeId: 'unknown-node', node: { id: 'unknown-node', type: 'text', props: {} } });
      }).toThrow(/not found in document/);
    });

    it('rejects a replacement subtree whose id collides with another node elsewhere in the document', () => {
      const doc = createSampleDoc();
      expect(() => {
        replaceNode(doc, {
          nodeId: 'heading-1',
          // 'button-1' already exists as heading-1's sibling.
          node: { id: 'heading-1', type: 'heading', props: {}, children: [{ id: 'button-1', type: 'text' }] },
        });
      }).toThrow(/Duplicate node ID "button-1"/);
    });

    it('does not mutate the input document', () => {
      const doc = createSampleDoc();
      const snapshot = JSON.parse(JSON.stringify(doc));

      replaceNode(doc, {
        nodeId: 'heading-1',
        node: { id: 'heading-1', type: 'heading', props: { title: 'Changed' } },
      });

      expect(doc).toEqual(snapshot);
    });
  });
});

describe('STORA-013: Generic Undo/Redo History Engine', () => {
  const createSampleDoc = (): PageDocument => {
    const doc = createBlankDocument('Test History Page');
    doc.document.children = [
      {
        id: 'section-1',
        type: 'section',
        styles: { base: { padding: '20px' } },
        children: [
          {
            id: 'container-1',
            type: 'container',
            children: [
              {
                id: 'heading-1',
                type: 'heading',
                props: { title: 'Initial Title' },
                children: [],
              },
            ],
          },
        ],
      },
      {
        id: 'section-2',
        type: 'section',
        children: [],
      },
    ];
    return doc;
  };

  describe('Acceptance Criteria 1: Undo/Redo restores identical document across all command mutations', () => {
    it('restores identical state for insertNode', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      const insertResult = manager.execute((doc) =>
        insertNode(doc, {
          parentId: 'container-1',
          node: { id: 'btn-1', type: 'button', props: { label: 'Click' } },
        }),
      );

      expect(manager.document).toEqual(insertResult.document);
      expect(manager.canUndo).toBe(true);

      // Undo -> restores initialDoc
      const undone = manager.undo();
      expect(undone).toEqual(initialDoc);
      expect(manager.document).toEqual(initialDoc);
      expect(manager.canRedo).toBe(true);

      // Redo -> restores insertResult.document
      const redone = manager.redo();
      expect(redone).toEqual(insertResult.document);
      expect(manager.document).toEqual(insertResult.document);
    });

    it('restores identical state for moveNode', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      const moveResult = manager.execute((doc) =>
        moveNode(doc, {
          nodeId: 'heading-1',
          targetParentId: 'section-2',
        }),
      );

      expect(manager.document).toEqual(moveResult.document);

      manager.undo();
      expect(manager.document).toEqual(initialDoc);

      manager.redo();
      expect(manager.document).toEqual(moveResult.document);
    });

    it('restores identical state for updateProps', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      const updateResult = manager.execute((doc) =>
        updateProps(doc, {
          nodeId: 'heading-1',
          props: { title: 'Brand New Title', level: 1 },
        }),
      );

      manager.undo();
      expect(manager.document).toEqual(initialDoc);

      manager.redo();
      expect(manager.document).toEqual(updateResult.document);
    });

    it('restores identical state for replaceNode (STORA-514: AI enhance apply/undo)', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      const replaceResult = manager.execute((doc) =>
        replaceNode(doc, {
          nodeId: 'heading-1',
          node: {
            id: 'heading-1',
            type: 'heading',
            props: { title: 'AI Enhanced Title' },
            children: [{ id: 'heading-1-badge', type: 'text', props: { text: 'New' } }],
          },
        }),
      );

      manager.undo();
      expect(manager.document).toEqual(initialDoc);

      manager.redo();
      expect(manager.document).toEqual(replaceResult.document);
    });

    it('restores identical state for updateStyle', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      const styleResult = manager.execute((doc) =>
        updateStyle(doc, {
          nodeId: 'heading-1',
          breakpoint: 'base',
          styles: { color: '#ff0000', fontSize: '32px' },
        }),
      );

      manager.undo();
      expect(manager.document).toEqual(initialDoc);

      manager.redo();
      expect(manager.document).toEqual(styleResult.document);
    });

    it('restores identical state for removeNode', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      const removeResult = manager.execute((doc) =>
        removeNode(doc, {
          nodeId: 'heading-1',
        }),
      );

      manager.undo();
      expect(manager.document).toEqual(initialDoc);

      manager.redo();
      expect(manager.document).toEqual(removeResult.document);
    });

    it('restores identical state for duplicateNode', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      const duplicateResult = manager.execute((doc) =>
        duplicateNode(doc, {
          nodeId: 'container-1',
        }),
      );

      manager.undo();
      expect(manager.document).toEqual(initialDoc);

      manager.redo();
      expect(manager.document).toEqual(duplicateResult.document);
    });

    it('restores identical state for wrapNodeIntoFrame (STORA-105)', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      const wrapResult = manager.execute((doc) =>
        wrapNodeIntoFrame(doc, {
          nodeIds: ['heading-1'],
          frameId: 'wrap-frame',
        }),
      );

      expect(manager.document).toEqual(wrapResult.document);
      expect(manager.canUndo).toBe(true);

      // Undo restores initialDoc
      manager.undo();
      expect(manager.document).toEqual(initialDoc);
      expect(manager.canRedo).toBe(true);

      // Redo restores wrapped document
      manager.redo();
      expect(manager.document).toEqual(wrapResult.document);
    });

    it('restores identical state for ungroupNodeFrame (STORA-106)', () => {
      const initialDoc = createSampleDoc();
      // First wrap into a frame
      const wrapResult = wrapNodeIntoFrame(initialDoc, {
        nodeIds: ['heading-1'],
        frameId: 'wrap-frame',
      });
      const manager = new DocumentHistoryManager(wrapResult.document);

      const ungroupResult = manager.execute((doc) =>
        ungroupNodeFrame(doc, {
          nodeId: 'wrap-frame',
        }),
      );

      expect(manager.document).toEqual(ungroupResult.document);
      expect(manager.canUndo).toBe(true);

      // Undo restores wrapped document
      manager.undo();
      expect(manager.document).toEqual(wrapResult.document);
      expect(manager.canRedo).toBe(true);

      // Redo restores ungrouped document
      manager.redo();
      expect(manager.document).toEqual(ungroupResult.document);
    });

    it('round trip: wrap followed by ungroup restores identical document structure', () => {
      const initialDoc = createSampleDoc();

      const wrapResult = wrapNodeIntoFrame(initialDoc, {
        nodeIds: ['heading-1'],
        frameId: 'temp-flex',
      });

      const ungroupResult = ungroupNodeFrame(wrapResult.document, {
        nodeId: 'temp-flex',
      });

      expect(ungroupResult.document).toEqual(initialDoc);
    });
  });

  describe('Acceptance Criteria 2: New action after undo clears redo stack', () => {
    it('clears redo future entries when a new action is pushed after undoing', () => {
      const doc0 = createSampleDoc();
      const history = new HistoryEngine<PageDocument>(doc0);

      // 1. First action
      const doc1 = updateProps(doc0, {
        nodeId: 'heading-1',
        props: { title: 'State 1' },
      }).document;
      history.push(doc1);

      // 2. Second action
      const doc2 = updateProps(doc1, {
        nodeId: 'heading-1',
        props: { title: 'State 2' },
      }).document;
      history.push(doc2);

      // 3. Third action
      const doc3 = updateProps(doc2, {
        nodeId: 'heading-1',
        props: { title: 'State 3' },
      }).document;
      history.push(doc3);

      expect(history.undoCount).toBe(3);
      expect(history.redoCount).toBe(0);

      // Undo twice -> goes back to doc1
      history.undo(); // back to doc2
      history.undo(); // back to doc1
      expect(history.present).toEqual(doc1);
      expect(history.undoCount).toBe(1);
      expect(history.redoCount).toBe(2);
      expect(history.canRedo()).toBe(true);

      // Execute a new diverging action
      const docDiverged = updateProps(doc1, {
        nodeId: 'heading-1',
        props: { title: 'State Diverged' },
      }).document;
      history.push(docDiverged);

      // Redo stack must be completely cleared
      expect(history.canRedo()).toBe(false);
      expect(history.redoCount).toBe(0);
      expect(history.redo()).toBeUndefined();
      expect(history.undoCount).toBe(2); // doc0 -> doc1 -> docDiverged
      expect(history.present).toEqual(docDiverged);
    });
  });

  describe('Acceptance Criteria 3: Configurable history limit and default limit tested', () => {
    it('uses default maxHistory limit of 50 and discards oldest states', () => {
      const initialDoc = createSampleDoc();
      const history = new HistoryEngine<PageDocument>(initialDoc);
      expect(history.limit).toBe(DEFAULT_MAX_HISTORY);
      expect(DEFAULT_MAX_HISTORY).toBe(50);

      // Push 60 new states
      let current = initialDoc;
      for (let i = 1; i <= 60; i++) {
        current = updateProps(current, {
          nodeId: 'heading-1',
          props: { count: i },
        }).document;
        history.push(current);
      }

      // Undo count should be capped at 50
      expect(history.undoCount).toBe(50);

      // Can undo exactly 50 times
      for (let i = 0; i < 50; i++) {
        expect(history.canUndo()).toBe(true);
        history.undo();
      }

      // 51st undo is impossible because the oldest 10 states were discarded
      expect(history.canUndo()).toBe(false);
      expect(history.undo()).toBeUndefined();

      // Oldest available state has count: 10
      const oldestAvailable = findNodeById(history.present.document, 'heading-1');
      expect(oldestAvailable?.props?.count).toBe(10);
    });

    it('enforces custom maxHistory limit (e.g. 5)', () => {
      const initialDoc = createSampleDoc();
      const history = new HistoryEngine<PageDocument>(initialDoc, { maxHistory: 5 });
      expect(history.limit).toBe(5);

      let current = initialDoc;
      for (let i = 1; i <= 10; i++) {
        current = updateProps(current, {
          nodeId: 'heading-1',
          props: { step: i },
        }).document;
        history.push(current);
      }

      expect(history.undoCount).toBe(5);

      // Undo 5 times
      for (let i = 0; i < 5; i++) {
        history.undo();
      }

      expect(history.canUndo()).toBe(false);
      const oldest = findNodeById(history.present.document, 'heading-1');
      expect(oldest?.props?.step).toBe(5);
    });
  });

  describe('History reset and clear functionality', () => {
    it('resets history stacks when loading a new document', () => {
      const doc1 = createSampleDoc();
      const manager = new DocumentHistoryManager(doc1);

      manager.execute((doc) =>
        updateProps(doc, {
          nodeId: 'heading-1',
          props: { title: 'Edited' },
        }),
      );
      expect(manager.canUndo).toBe(true);

      const newDoc = createBlankDocument('New Fresh Page');
      manager.reset(newDoc);

      expect(manager.document).toEqual(newDoc);
      expect(manager.canUndo).toBe(false);
      expect(manager.canRedo).toBe(false);
      expect(manager.getState().undoCount).toBe(0);
      expect(manager.getState().redoCount).toBe(0);
    });

    it('clears past and future while retaining current present state', () => {
      const doc1 = createSampleDoc();
      const history = new HistoryEngine<PageDocument>(doc1);

      const modified = updateProps(doc1, {
        nodeId: 'heading-1',
        props: { title: 'Keep this' },
      }).document;
      history.push(modified);

      expect(history.canUndo()).toBe(true);

      history.clear();
      expect(history.present).toEqual(modified);
      expect(history.canUndo()).toBe(false);
      expect(history.canRedo()).toBe(false);
    });
  });

  describe('STORA-510: Grouped-history transactions (beginTransaction/endTransaction)', () => {
    it('collapses multiple execute() calls made during a transaction into a single undo entry', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      manager.beginTransaction();
      const r1 = manager.execute((doc) =>
        insertNode(doc, {
          parentId: 'container-1',
          node: { id: 'ai-section-1', type: 'section', children: [] },
        }),
      );
      const r2 = manager.execute((doc) =>
        insertNode(doc, {
          parentId: 'container-1',
          node: { id: 'ai-section-2', type: 'section', children: [] },
        }),
      );
      const r3 = manager.execute((doc) =>
        insertNode(doc, {
          parentId: 'container-1',
          node: { id: 'ai-section-3', type: 'section', children: [] },
        }),
      );
      manager.endTransaction();

      // The live document reflects every insert made during the transaction.
      expect(manager.document).toEqual(r3.document);
      expect(r1.document).not.toEqual(r2.document);
      expect(r2.document).not.toEqual(r3.document);

      // Exactly one undo entry was recorded for the whole group.
      expect(manager.getState().undoCount).toBe(1);
      expect(manager.canUndo).toBe(true);

      // A single undo() reverts ALL THREE inserts at once, back to the pre-transaction state.
      const undone = manager.undo();
      expect(undone).toEqual(initialDoc);
      expect(manager.document).toEqual(initialDoc);
      expect(manager.canUndo).toBe(false);
      expect(manager.canRedo).toBe(true);

      // A single redo() restores the fully-generated state again.
      const redone = manager.redo();
      expect(redone).toEqual(r3.document);
    });

    it('does not create an empty undo entry when a transaction makes no changes', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      manager.beginTransaction();
      manager.endTransaction();

      expect(manager.canUndo).toBe(false);
      expect(manager.getState().undoCount).toBe(0);
    });

    it('canUndo/canRedo stay correct for manual actions performed after a transaction', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      manager.beginTransaction();
      manager.execute((doc) =>
        insertNode(doc, {
          parentId: doc.document.id,
          node: { id: 'gen-1', type: 'section', children: [] },
        }),
      );
      manager.execute((doc) =>
        insertNode(doc, {
          parentId: doc.document.id,
          node: { id: 'gen-2', type: 'section', children: [] },
        }),
      );
      manager.endTransaction();

      expect(manager.getState().undoCount).toBe(1);

      // A manual edit after the generation session is its own separate undo entry.
      const manualResult = manager.execute((doc) =>
        updateProps(doc, { nodeId: 'heading-1', props: { title: 'Manual edit after generate' } }),
      );
      expect(manager.getState().undoCount).toBe(2);
      expect(manager.canUndo).toBe(true);
      expect(manager.canRedo).toBe(false);

      // Undo once: only the manual edit is reverted, the whole generated group stays.
      manager.undo();
      expect(manager.document).not.toEqual(manualResult.document);
      expect(manager.document?.document.children?.some((n) => n.id === 'gen-1')).toBe(true);
      expect(manager.document?.document.children?.some((n) => n.id === 'gen-2')).toBe(true);
      expect(manager.canRedo).toBe(true);

      // Undo again: the entire generated group is reverted in one step.
      manager.undo();
      expect(manager.document).toEqual(initialDoc);
      expect(manager.canUndo).toBe(false);
    });

    it('nested transactions only take effect at the outermost begin/end pair', () => {
      const initialDoc = createSampleDoc();
      const manager = new DocumentHistoryManager(initialDoc);

      manager.beginTransaction();
      manager.beginTransaction();
      manager.execute((doc) =>
        insertNode(doc, {
          parentId: 'container-1',
          node: { id: 'nested-1', type: 'section', children: [] },
        }),
      );
      manager.endTransaction(); // inner end — should NOT commit yet
      expect(manager.canUndo).toBe(false);

      manager.execute((doc) =>
        insertNode(doc, {
          parentId: 'container-1',
          node: { id: 'nested-2', type: 'section', children: [] },
        }),
      );
      manager.endTransaction(); // outer end — commits the whole group as one entry

      expect(manager.getState().undoCount).toBe(1);
      manager.undo();
      expect(manager.document).toEqual(initialDoc);
    });
  });
});

describe('STORA-014: Schema Migration Registry and Document Migration', () => {
  describe('Acceptance Criteria 1: migrateDocument() migrates legacy versions to v1 preserving semantics', () => {
    it('migrates 0.1.0 alpha format (root key, flat styles) to v1.0.0', () => {
      const legacyAlphaDoc = {
        schema: 'stora.page',
        version: '0.1.0',
        metadata: {
          title: 'Alpha Legacy Page',
        },
        root: {
          id: 'root-page',
          type: 'page',
          styles: {
            backgroundColor: '#ffffff',
            minHeight: '100vh',
          },
          children: [
            {
              id: 'section-1',
              type: 'section',
              styles: {
                padding: '24px',
              },
              children: [
                {
                  id: 'heading-1',
                  type: 'heading',
                  props: { title: 'Legacy Title' },
                  styles: {
                    color: '#333333',
                    fontSize: '20px',
                  },
                  children: [],
                },
              ],
            },
          ],
        },
      };

      const result = migrateDocument(legacyAlphaDoc);

      expect(result.success).toBe(true);
      expect(result.document).toBeDefined();
      expect(result.diagnostic.stepsApplied).toBe(6);
      expect(result.diagnostic.sourceVersion).toBe('0.1.0');
      expect(result.diagnostic.targetVersion).toBe('1.5.0');

      const doc = result.document!;
      expect(doc.version).toBe('1.5.0');
      expect(doc.schema).toBe('stora.page');
      expect(doc.document.id).toBe('root-page');

      // Styles must be converted to responsive { base: ... }
      expect(doc.document.styles?.base).toEqual({
        backgroundColor: '#ffffff',
        minHeight: '100vh',
      });

      const section = doc.document.children?.[0];
      expect(section?.styles?.base).toEqual({ padding: '24px' });

      const heading = section?.children?.[0];
      expect(heading?.props?.title).toBe('Legacy Title');
      expect(heading?.styles?.base).toEqual({
        color: '#333333',
        fontSize: '20px',
      });

      // Migrated document passes schema validation completely
      const validation = validateDocument(doc);
      expect(validation.valid).toBe(true);
    });

    it('migrates 0.9.0 beta format to v1.0.0', () => {
      const betaDoc = {
        schema: 'stora.page',
        version: '0.9.0',
        document: {
          id: 'root-page',
          type: 'page',
          children: [],
        },
      };

      const result = migrateDocument(betaDoc);
      expect(result.success).toBe(true);
      expect(result.document?.version).toBe('1.5.0');
      expect(result.document?.metadata?.title).toBe('Migrated Page');
      expect(result.document?.metadata?.category).toBe('general');
    });

    it('migrates shorthand version "1.0" to "1.0.0"', () => {
      const shorthandDoc = {
        schema: 'stora.page',
        version: '1.0',
        document: {
          id: 'root-page',
          type: 'page',
          children: [],
        },
      };

      const result = migrateDocument(shorthandDoc);
      expect(result.success).toBe(true);
      expect(result.document?.version).toBe('1.5.0');
    });
  });

  describe('Acceptance Criteria 2: Current document experiences zero changes during migration', () => {
    it('returns unmodified copy when document is already at current 1.0.0 schema', () => {
      const currentDoc = createBlankDocument('Current Live Page');
      currentDoc.document.children = [
        {
          id: 'sec-1',
          type: 'section',
          children: [
            {
              id: 'btn-1',
              type: 'button',
              props: { label: 'Click' },
              children: [],
            },
          ],
        },
      ];

      const snapshot = JSON.parse(JSON.stringify(currentDoc));
      const result = migrateDocument(currentDoc);

      expect(result.success).toBe(true);
      expect(result.diagnostic.stepsApplied).toBe(0);
      expect(result.diagnostic.sourceVersion).toBe('1.5.0');
      expect(result.diagnostic.targetVersion).toBe('1.5.0');
      expect(result.document).toEqual(snapshot);
      expect(currentDoc).toEqual(snapshot); // input untouched
    });
  });

  describe('Acceptance Criteria 3: Versions without migration path fail with structured compatibility error', () => {
    it('returns structured NO_MIGRATION_PATH error for unknown legacy or future schema version', () => {
      const futureDoc = {
        schema: 'stora.page',
        version: '2.0.0', // Unsupported future version
        document: {
          id: 'root-page',
          type: 'page',
          children: [],
        },
      };

      const result = migrateDocument(futureDoc);

      expect(result.success).toBe(false);
      expect(result.document).toBeUndefined();
      expect(result.diagnostic.success).toBe(false);
      expect(result.diagnostic.sourceVersion).toBe('2.0.0');
      expect(result.diagnostic.targetVersion).toBe('1.5.0');
      expect(result.diagnostic.errors).toBeDefined();
      expect(result.diagnostic.errors?.length).toBeGreaterThan(0);

      const err = result.diagnostic.errors?.[0];
      expect(err?.code).toBe('NO_MIGRATION_PATH');
      expect(err?.message).toContain('No migration path found from schema version "2.0.0" to "1.5.0"');
    });

    it('returns structured INVALID_SOURCE_DOCUMENT error for invalid input', () => {
      const result = migrateDocument(null);
      expect(result.success).toBe(false);
      expect(result.diagnostic.errors?.[0].code).toBe('INVALID_SOURCE_DOCUMENT');
    });
  });

  describe('Migration Path Discovery, Dry-Run, and Custom Registry', () => {
    it('supports dry-run mode without generating final payload', () => {
      const legacyDoc = {
        schema: 'stora.page',
        version: '0.1.0',
        root: { id: 'root-page', type: 'page' },
      };

      const result = migrateDocument(legacyDoc, { dryRun: true });

      expect(result.success).toBe(true);
      expect(result.diagnostic.dryRun).toBe(true);
      expect(result.diagnostic.stepsApplied).toBe(6);
      expect(result.diagnostic.migrationPath).toEqual(['0.1.0', '1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0']);
      expect(result.document).toBeUndefined();
    });

    it('checks migration capabilities with canMigrate and getMigrationPath', () => {
      expect(canMigrate('0.1.0')).toBe(true);
      expect(canMigrate('0.9.0')).toBe(true);
      expect(canMigrate('1.0.0')).toBe(true);
      expect(canMigrate('99.0.0')).toBe(false);

      expect(getMigrationPath('0.1.0')).toEqual(['0.1.0', '1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0']);
      expect(getMigrationPath('99.0.0')).toBeNull();
    });

    it('supports multi-step graph resolution in custom MigrationRegistry', () => {
      const customRegistry = new MigrationRegistry();
      customRegistry.register({
        fromVersion: '0.0.1',
        toVersion: '0.0.2',
        migrate: (doc) => ({ ...doc, version: '0.0.2', step1: true }),
      });
      customRegistry.register({
        fromVersion: '0.0.2',
        toVersion: '1.0.0',
        migrate: (doc) => ({
          ...doc,
          schema: 'stora.page',
          version: '1.0.0',
          document: { id: 'root-page', type: 'page', children: [] },
          step2: true,
        }),
      });

      expect(customRegistry.findPath('0.0.1', '1.0.0')).toEqual(['0.0.1', '0.0.2', '1.0.0']);

      const doc = { version: '0.0.1' };
      const result = migrateDocument(doc, {
        registry: customRegistry,
        targetVersion: '1.0.0',
        validate: false,
      });

      expect(result.success).toBe(true);
      expect(result.diagnostic.stepsApplied).toBe(2);
      expect((result.document as unknown as Record<string, unknown>).step1).toBe(true);
      expect((result.document as unknown as Record<string, unknown>).step2).toBe(true);
    });
  });
});

describe('STORA-041: navigation target resolution', () => {
  const tree = {
    id: 'root',
    type: 'page',
    children: [
      {
        id: 'first',
        type: 'section',
        children: [
          { id: 'first-child-a', type: 'text' },
          { id: 'first-child-b', type: 'text' },
        ],
      },
      { id: 'second', type: 'section', children: [] },
    ],
  };

  it('returns the parent id for a nested node', () => {
    expect(getNavigationTarget(tree, 'first', 'parent')).toBe('root');
    expect(getNavigationTarget(tree, 'first-child-a', 'parent')).toBe('first');
  });

  it('returns null for the parent of root', () => {
    expect(getNavigationTarget(tree, 'root', 'parent')).toBeNull();
  });

  it('returns the first child id, or null for a leaf/empty-children node', () => {
    expect(getNavigationTarget(tree, 'root', 'child')).toBe('first');
    expect(getNavigationTarget(tree, 'first', 'child')).toBe('first-child-a');
    expect(getNavigationTarget(tree, 'first-child-a', 'child')).toBeNull();
    expect(getNavigationTarget(tree, 'second', 'child')).toBeNull();
  });

  it('returns adjacent sibling ids and null at the boundaries', () => {
    expect(getNavigationTarget(tree, 'first', 'next-sibling')).toBe('second');
    expect(getNavigationTarget(tree, 'second', 'next-sibling')).toBeNull();
    expect(getNavigationTarget(tree, 'second', 'previous-sibling')).toBe('first');
    expect(getNavigationTarget(tree, 'first', 'previous-sibling')).toBeNull();
    expect(getNavigationTarget(tree, 'first-child-b', 'previous-sibling')).toBe('first-child-a');
  });

  it('returns null for prev/next-sibling on root (no parent)', () => {
    expect(getNavigationTarget(tree, 'root', 'previous-sibling')).toBeNull();
    expect(getNavigationTarget(tree, 'root', 'next-sibling')).toBeNull();
  });

  it('returns null for an unknown nodeId', () => {
    expect(getNavigationTarget(tree, 'does-not-exist', 'parent')).toBeNull();
  });
});

describe('STORA-302 / STORA-340: updateActions Command', () => {
  it('updates action pipelines on a target node and emits ACTIONS_UPDATED event', () => {
    const doc = createBlankDocument('Actions Test');
    doc.document.children = [
      {
        id: 'btn-1',
        type: 'button',
        props: { label: 'Click Me' },
      },
    ];

    const pipelines = [
      {
        id: 'pipe-1',
        trigger: 'click' as const,
        enabled: true,
        steps: [
          {
            id: 'step-1',
            type: 'show_toast' as const,
            payload: { message: 'Hello!', type: 'success' },
          },
        ],
      },
    ];

    const result = updateActions(doc, { nodeId: 'btn-1', actions: pipelines });
    expect(result.event.type).toBe('ACTIONS_UPDATED');
    expect(result.event.nodeId).toBe('btn-1');

    const updatedNode = result.document.document.children?.[0];
    expect(updatedNode?.actions).toEqual(pipelines);

    // Ensure input document was not mutated
    expect(doc.document.children?.[0].actions).toBeUndefined();
  });

  it('removes actions when actions is set to null or empty array', () => {
    const doc = createBlankDocument('Actions Clear Test');
    doc.document.children = [
      {
        id: 'btn-1',
        type: 'button',
        props: { label: 'Click Me' },
        actions: [
          {
            id: 'pipe-1',
            trigger: 'click' as const,
            steps: [{ id: 'step-1', type: 'reset_form' as const }],
          },
        ],
      },
    ];

    const nullResult = updateActions(doc, { nodeId: 'btn-1', actions: null });
    expect(nullResult.document.document.children?.[0].actions).toBeUndefined();

    const emptyResult = updateActions(doc, { nodeId: 'btn-1', actions: [] });
    expect(emptyResult.document.document.children?.[0].actions).toBeUndefined();
  });

  it('throws error when target nodeId is not found', () => {
    const doc = createBlankDocument('Not Found Test');
    expect(() =>
      updateActions(doc, { nodeId: 'unknown-node', actions: [] }),
    ).toThrow('Cannot update actions: Node with ID "unknown-node" not found in document.');
  });
});
