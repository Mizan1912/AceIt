const fs=require('fs');const f='src/modules/newexam.ts';let c=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');
const pairs=[
['const UNIT = /^(?:unit|chapter|module|part)\\s*','const UNIT = /^(?:unit|chapter|module)\\s*'],
[`    const subj = head.match(SUBJECT_AT_START);`,`    // "Part I Mathematics" / "Section B: Physics" also start a subject.
    const subj = head.replace(/^(?:part|section|paper)\\s+[a-z0-9]{1,4}\\b\\s*[:.\\-–]?\\s*/i, "").match(SUBJECT_AT_START);`],
[`      const rest = head.slice(subj[0].length)`,`      const rest = head.slice(head.indexOf(subj[0]) + subj[0].length)`],
[`        subjects.push({ name: titleCase(subj[0]).replace(/^Maths$/i, "Mathematics"), chapters: [], loose: [] });`,`        const name = titleCase(subj[0]).replace(/^Maths$/i, "Mathematics");
        // A subject seen again (a second paper) adds to the first one.
        const seen = subjects.find((x) => x.name === name);
        if (seen) subjects.push(subjects.splice(subjects.indexOf(seen), 1)[0]!);
        else subjects.push({ name, chapters: [], loose: [] });`],
[`    const ch = { name: tidy(rest), body: [] };
    s.chapters.push(ch);`,`    const name = tidy(rest);
    const again = name && s.chapters.find((c) => c.name.toLowerCase() === name.toLowerCase());
    // The same unit in a second paper: keep the first, ignore the repeat's text.
    const ch = again ? { name, body: [] } : { name, body: [] as string[] };
    if (!again) s.chapters.push(ch);`],
];
for(const [a,b] of pairs){if(!c.includes(a))throw new Error(a.slice(0,50));c=c.split(a).join(b);}
fs.writeFileSync(f,c);
