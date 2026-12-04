-- Owner expanded this funded campaign. Keep the original job, claims and funding.
UPDATE caracas_job SET rule=json_set(rule,'$.city','venezuela','$.areas',json('[]')),revision=revision+1 WHERE id=1;
