import sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1], data_only=True)
for ws in wb.worksheets:
    print(f"=== SHEET {ws.title} ({ws.max_row}x{ws.max_column})")
    for row in ws.iter_rows(values_only=True):
        if any(c is not None for c in row):
            print(" | ".join("" if c is None else str(c) for c in row))
