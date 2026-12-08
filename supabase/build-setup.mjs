import { readFileSync, writeFileSync } from 'node:fs'

const migrations = [
  ['schema', "to_regclass('public.products')"],
  ['pharmacy-workflows', "to_regprocedure('public.create_sale(jsonb,text,numeric,text,uuid,text,text)')"],
  ['offline-sync', "to_regprocedure('public.apply_offline_edit(uuid,uuid,text,jsonb,timestamptz)')"],
  ['purchase-costs-and-account-history', "to_regprocedure('public.add_supplier_with_delivery(text,text,jsonb)')"],
  ['delete-records', "to_regprocedure('public.delete_record(text,text)')"],
]

const delimiter = '$near_me_setup$'
const read = (url) => readFileSync(url, 'utf8').replace(/\r\n/g, '\n')
const steps = migrations.map(([name, installed]) => {
  const source = read(new URL(`./${name}.sql`, import.meta.url)).trim()
  if (!source.startsWith('begin;\n') || !source.endsWith('\ncommit;')) throw new Error(`Expected a transaction in ${name}.sql.`)
  const body = source.slice('begin;'.length, -'commit;'.length).replace(/^notify pgrst, 'reload schema';$/gm, '').trim()
  const tag = `$${name.replaceAll('-', '_')}_migration$`
  if (body.includes(tag) || body.includes(delimiter)) throw new Error(`SQL delimiter collision in ${name}.sql.`)
  return `  if ${installed} is null then\n    execute ${tag}\n${body}\n    ${tag};\n  end if;`
})

const bundle = `begin;

do ${delimiter}
begin
${steps.join('\n\n')}
end;
${delimiter};

notify pgrst, 'reload schema';

commit;
`

const output = new URL('./setup.sql', import.meta.url)
if (process.argv.includes('--check')) {
  if (read(output) !== bundle) throw new Error('Run npm run db:setup to regenerate supabase/setup.sql.')
} else {
  writeFileSync(output, bundle)
}
