function i(r){if(!r)return"";const t=String(r).trim();return t?/^https?:\/\//i.test(t)||t.startsWith("/")?t:t.includes(".")&&!t.includes(" ")?`https://${t}`:t:""}export{i as f};
