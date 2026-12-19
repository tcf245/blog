// Run: npm test  (node --test with built-in TypeScript type stripping)
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ExtendedRecordMap } from "notion-types";
import { fillTableRows, tableIdsNeedingRows, type OfficialRichText, type RawTableRow } from "./notion-table.ts";

type TextItem = Extract<OfficialRichText[number], { type: "text" }>;

const textItem = (
    content: string,
    annotations: Partial<TextItem["annotations"]> = {},
    linkUrl?: string,
): TextItem => ({
    type: "text",
    text: { content, link: linkUrl ? { url: linkUrl } : null },
    annotations: {
        bold: false,
        italic: false,
        strikethrough: false,
        underline: false,
        code: false,
        color: "default",
        ...annotations,
    },
    plain_text: content,
    href: linkUrl ?? null,
});

const makeRecordMap = (blocks: Record<string, Record<string, unknown>>): ExtendedRecordMap => ({
    block: Object.fromEntries(
        Object.entries(blocks).map(([id, value]) => [id, { type: "reader", value }]),
    ),
    collection: {},
    collection_view: {},
    collection_query: {},
    signed_urls: {},
    notion_user: {},
} as unknown as ExtendedRecordMap);

test("fillTableRows fills header row and body rows in table column order", () => {
    const recordMap = makeRecordMap({
        t1: {
            id: "t1",
            type: "table",
            content: ["r1", "r2"],
            format: {
                table_block_column_order: ["col-a", "col-b"],
                table_block_column_header: true,
            },
        },
        r1: { id: "r1", type: "table_row", parent_id: "t1", properties: {} },
        r2: { id: "r2", type: "table_row", parent_id: "t1", properties: {} },
    });

    const rawRows: RawTableRow[] = [
        { id: "r1", type: "table_row", table_row: { cells: [[textItem("Name")], [textItem("Value")]] } },
        { id: "r2", type: "table_row", table_row: { cells: [[textItem("Alpha")], [textItem("42")]] } },
    ];

    fillTableRows(recordMap, rawRows);

    const table = recordMap.block.t1.value as unknown as { format: { table_block_column_header: boolean } };
    const header = recordMap.block.r1.value as unknown as { properties: Record<string, unknown> };
    const body = recordMap.block.r2.value as unknown as { properties: Record<string, unknown> };

    assert.equal(table.format.table_block_column_header, true);
    assert.deepEqual(header.properties, { "col-a": [["Name"]], "col-b": [["Value"]] });
    assert.deepEqual(body.properties, { "col-a": [["Alpha"]], "col-b": [["42"]] });
});

test("fillTableRows converts bold, italic, code, strikethrough, and link annotations", () => {
    const recordMap = makeRecordMap({
        t1: {
            id: "t1",
            type: "table",
            content: ["r1"],
            format: { table_block_column_order: ["0", "1"] },
        },
        r1: { id: "r1", type: "table_row", parent_id: "t1", properties: {} },
    });

    const rawRows: RawTableRow[] = [
        {
            id: "r1",
            type: "table_row",
            table_row: {
                cells: [
                    [
                        textItem("bold", { bold: true }),
                        textItem(" "),
                        textItem("code", { code: true }),
                    ],
                    [
                        textItem("styled", { italic: true, strikethrough: true }, "https://example.com"),
                    ],
                ],
            },
        },
    ];

    fillTableRows(recordMap, rawRows);

    const row = recordMap.block.r1.value as unknown as { properties: Record<string, unknown> };
    assert.deepEqual(row.properties, {
        "0": [
            ["bold", [["b"]]],
            [" "],
            ["code", [["c"]]],
        ],
        "1": [
            ["styled", [["i"], ["s"], ["a", "https://example.com"]]],
        ],
    });
});

test("fillTableRows handles ragged rows with fewer cells than table_width", () => {
    const recordMap = makeRecordMap({
        t1: {
            id: "t1",
            type: "table",
            content: ["r1"],
            format: { table_block_column_order: ["0", "1", "2"] },
        },
        r1: { id: "r1", type: "table_row", parent_id: "t1", properties: {} },
    });

    const rawRows: RawTableRow[] = [
        { id: "r1", type: "table_row", table_row: { cells: [[textItem("only")], [textItem("two")]] } },
    ];

    fillTableRows(recordMap, rawRows);

    const row = recordMap.block.r1.value as unknown as { properties: Record<string, unknown> };
    assert.deepEqual(row.properties, { "0": [["only"]], "1": [["two"]] });
    assert.equal(row.properties["2"], undefined);
});

test("fillTableRows leaves already-filled table_row properties untouched", () => {
    const existing = { "0": [["Keep"]], "1": [["Me"]] };
    const recordMap = makeRecordMap({
        t1: {
            id: "t1",
            type: "table",
            content: ["r1"],
            format: { table_block_column_order: ["0", "1"] },
        },
        r1: { id: "r1", type: "table_row", parent_id: "t1", properties: { ...existing } },
    });

    const rawRows: RawTableRow[] = [
        { id: "r1", type: "table_row", table_row: { cells: [[textItem("Overwrite")], [textItem("Nope")]] } },
    ];

    fillTableRows(recordMap, rawRows);

    const row = recordMap.block.r1.value as unknown as { properties: Record<string, unknown> };
    assert.deepEqual(row.properties, existing);
});

test("tableIdsNeedingRows returns only tables with unfilled table_row children", () => {
    const recordMap = makeRecordMap({
        t_empty: {
            id: "t_empty",
            type: "table",
            content: ["r_empty"],
            format: { table_block_column_order: ["0", "1"] },
        },
        r_empty: { id: "r_empty", type: "table_row", parent_id: "t_empty", properties: {} },
        t_filled: {
            id: "t_filled",
            type: "table",
            content: ["r_filled"],
            format: { table_block_column_order: ["0", "1"] },
        },
        r_filled: {
            id: "r_filled",
            type: "table_row",
            parent_id: "t_filled",
            properties: { "0": [["Already"]] },
        },
        t_no_rows: {
            id: "t_no_rows",
            type: "table",
            content: [],
            format: { table_block_column_order: ["0"] },
        },
    });

    assert.deepEqual(tableIdsNeedingRows(recordMap), ["t_empty"]);
});
