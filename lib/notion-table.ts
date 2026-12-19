import { convertRichText } from "notion-compat";
import type { Decoration, ExtendedRecordMap } from "notion-types";

export type OfficialRichText = Parameters<typeof convertRichText>[0];

export interface RawTableRow {
    id: string;
    type?: string;
    table_row?: {
        cells?: OfficialRichText[];
    };
}

interface TableBlock {
    id: string;
    type?: string;
    content?: string[];
    format?: {
        table_block_column_order?: string[];
        table_block_column_header?: boolean;
        table_block_row_header?: boolean;
    };
}

interface TableRowBlock {
    id: string;
    type?: string;
    parent_id?: string;
    properties?: Record<string, Decoration[]>;
}

const getBlockValue = <T>(recordMap: ExtendedRecordMap, id: string | undefined): T | undefined => {
    if (!id) return undefined;
    return recordMap.block[id]?.value as unknown as T | undefined;
};

const hasAnyColumnProperty = (row: TableRowBlock, columnOrder: readonly string[]): boolean => {
    const props = row.properties;
    if (!props) return false;
    if (columnOrder.length > 0) {
        return columnOrder.some((columnId) => props[columnId] !== undefined);
    }
    return Object.keys(props).length > 0;
};

/**
 * Returns IDs of `table` blocks that have at least one `table_row` child
 * whose properties are missing for all column IDs.
 */
export const tableIdsNeedingRows = (recordMap: ExtendedRecordMap): string[] => {
    const tableIds: string[] = [];
    for (const entry of Object.values(recordMap.block)) {
        const block = entry?.value as unknown as TableBlock | undefined;
        if (block?.type !== "table") continue;
        const columnOrder = block.format?.table_block_column_order ?? [];
        const rowIds = block.content ?? [];
        const needsRows = rowIds.some((rowId) => {
            const row = getBlockValue<TableRowBlock>(recordMap, rowId);
            return row?.type === "table_row" && !hasAnyColumnProperty(row, columnOrder);
        });
        if (needsRows) tableIds.push(block.id);
    }
    return tableIds;
};

/**
 * Copies official-API `table_row.cells` into `recordMap` `table_row` block
 * `properties` keyed by the parent table's `table_block_column_order` (falling
 * back to String(i) when the parent order is unavailable). Rows that already
 * have properties for any of their column IDs are left untouched.
 */
export const fillTableRows = (
    recordMap: ExtendedRecordMap,
    rawRows: readonly RawTableRow[],
): ExtendedRecordMap => {
    const rawById = new Map<string, OfficialRichText[]>();
    for (const raw of rawRows) {
        if (raw.type !== undefined && raw.type !== "table_row") continue;
        if (Array.isArray(raw.table_row?.cells)) {
            rawById.set(raw.id, raw.table_row.cells);
        }
    }

    for (const entry of Object.values(recordMap.block)) {
        const block = entry?.value as unknown as TableRowBlock | undefined;
        if (block?.type !== "table_row") continue;
        const cells = rawById.get(block.id);
        if (!cells) continue;

        const parent = getBlockValue<TableBlock>(recordMap, block.parent_id);
        const parentOrder = parent?.format?.table_block_column_order;
        const columnIds = Array.isArray(parentOrder) && parentOrder.length > 0
            ? parentOrder
            : cells.map((_, i) => String(i));

        if (hasAnyColumnProperty(block, columnIds)) continue;

        const properties = block.properties ?? (block.properties = {});
        const limit = Math.min(cells.length, columnIds.length);
        for (let i = 0; i < limit; i++) {
            const decorations = convertRichText(cells[i]);
            if (decorations.length > 0) {
                properties[columnIds[i]] = decorations;
            }
        }
    }

    return recordMap;
};
