---
type: Ontology
title: "購入申請の簡易承認"
---

## 購入申請のルール（架空）

申請額が30,000円未満で、かつ予算内の購入申請を簡易承認の対象とします。

Accounting の「ルールで判定」でこのノートを選び、申請額に `29800` を入力します。「予算内か」が未回答なら「未確定」、「はい」なら「該当」です。申請額を `30000` に変えると「非該当」になります。

## ルールの定義

```jsonld
{
  "@context": {
    "owl": "http://www.w3.org/2002/07/owl#",
    "rdfs": "http://www.w3.org/2000/01/rdf-schema#",
    "xsd": "http://www.w3.org/2001/XMLSchema#",
    "skos": "http://www.w3.org/2004/02/skos/core#",
    "dct": "http://purl.org/dc/terms/",
    "onto": "https://github.com/takeshy/onto-ts#",
    "ex": {
      "@id": "https://example.org/purchase-approval#",
      "@prefix": true
    }
  },
  "@graph": [
    {
      "@id": "https://example.org/purchase-approval#",
      "@type": "owl:Ontology",
      "dct:title": "購入申請の簡易承認"
    },
    {
      "@id": "ex:source/policy",
      "@type": "dct:BibliographicResource",
      "dct:identifier": "policy",
      "dct:title": "購入申請のルール（架空）",
      "dct:references": "/purchase-approval-ja.md"
    },
    {
      "@id": "ex:amount",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:label": "申請額（円）",
      "rdfs:range": {
        "@id": "xsd:integer"
      }
    },
    {
      "@id": "ex:within_budget",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:label": "予算内か",
      "rdfs:range": {
        "@id": "xsd:boolean"
      }
    },
    {
      "@id": "ex:FastTrack",
      "@type": "owl:Class",
      "dct:source": [
        {
          "@id": "ex:source/policy"
        }
      ],
      "skos:prefLabel": "簡易承認の対象",
      "owl:equivalentClass": {
        "@type": "owl:Class",
        "owl:intersectionOf": {
          "@list": [
            {
              "@type": "owl:Restriction",
              "owl:onProperty": {
                "@id": "ex:amount"
              },
              "owl:someValuesFrom": {
                "@type": "rdfs:Datatype",
                "owl:onDatatype": {
                  "@id": "xsd:integer"
                },
                "owl:withRestrictions": {
                  "@list": [
                    {
                      "xsd:maxExclusive": 30000
                    }
                  ]
                }
              }
            },
            {
              "@type": "owl:Restriction",
              "owl:onProperty": {
                "@id": "ex:within_budget"
              },
              "owl:hasValue": true
            }
          ]
        }
      }
    }
  ]
}
```

## テスト用の入力例と期待結果

```json
{
  "individuals": {
    "approved": {
      "values": {
        "amount": 29800,
        "within_budget": true
      }
    },
    "limit": {
      "values": {
        "amount": 30000,
        "within_budget": true
      }
    },
    "overBudget": {
      "values": {
        "amount": 29800,
        "within_budget": false
      }
    },
    "pending": {
      "values": {
        "amount": 29800
      }
    }
  },
  "expected": {
    "approved": {
      "FastTrack": "entailed"
    },
    "limit": {
      "FastTrack": "refuted"
    },
    "overBudget": {
      "FastTrack": "refuted"
    },
    "pending": {
      "FastTrack": "unknown"
    }
  }
}
```
