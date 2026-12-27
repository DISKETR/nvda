"""Retain a newer deployed daily file when a CI cache is cold or Yahoo is down."""
from pathlib import Path
from urllib.request import urlopen, Request
import csv
import datetime as dt
from refresh import HEADER, NY, publish

def restore(payload, output):
    if len(payload)>150000:
        return
    table=list(csv.reader(payload.decode('utf-8-sig').splitlines()))
    if not 201<=len(table)<=300 or table[0]!=HEADER.split(','):
        return
    previous=''
    for row in table[1:]:
        if len(row)!=10 or row[-2:]!=['',''] or not row[0]>previous:
            return
        day=dt.date.fromisoformat(row[0])
        if day.isoformat()!=row[0] or day>dt.datetime.now(NY).date() or day.weekday()>4:
            return
        if any(not 0<float(s)<1e14 or not s.replace('.','',1).isdigit() for s in row[1:8]):
            return
        previous=row[0]
    publish(output,table[1:])

if __name__=='__main__':
    cache=Path('.cache/daily.csv')
    output=Path('docs/data/daily.csv')
    for kind in ('cache','site'):
        try:
            if kind=='cache':
                data=cache.read_bytes()
            else:
                url='https://disketr.github.io/nvda/data/daily.csv'
                with urlopen(Request(url,headers={'Cache-Control':'no-cache'}),timeout=7) as r:
                    data=r.read(150001)
            restore(data,output)
        except (ValueError,OSError,csv.Error,RuntimeError,AssertionError) as exc:
            print('Previous snapshot unavailable:',kind,type(exc).__name__)

