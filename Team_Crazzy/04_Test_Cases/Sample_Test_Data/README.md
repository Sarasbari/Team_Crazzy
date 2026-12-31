# Sample test data

All data is synthetic.

| File | Use |
|---|---|
| `sample_complaints.csv` | Complaints to type into the citizen portal, with the expected result |
| `instruction_like_inputs.csv` | Attack and ordinary sentences for the input safety screen (extension 2) |
| `policy_bad_files/` | Policy files that must be rejected, leaving the active version unchanged (extension 1) |
| `grievance_history_sample.csv` | First 25 rows of the 800 case history |

The full data set, including policy versions V2, V3 and V4, is in
[`01_Source_Code/Database/data/`](../../01_Source_Code/Database/data/).

## Expected rejections

| File | Message |
|---|---|
| `duplicate_id.csv` | line 52: category_id C001 repeats line 2 |
| `unknown_department.csv` | line 9: C008 references unknown department D999 |
| `unknown_field.csv` | line 8: C007 references unknown field floor_number |
| `unsafe_closure.csv` | line 18: C017 permits auto-resolution of a protected category |

Each file replaces `grievance_category_master.csv` in the V3 set. To check all of them at once,
run `npm run policy:check` in `01_Source_Code`.
