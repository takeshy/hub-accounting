---
type: Ontology
title: "Purchase approval"
---

## Sample purchasing policy

A purchase qualifies for fast-track approval if the amount is below ¥30,000 and the purchase is within budget.

Open **Check rules** in Accounting, choose this note and enter `29800`. Leave **Within budget?** unanswered for **Undecided**, then choose **Yes** for **Applies**. Change the amount to `30000` for **Does not apply**.

## Rule definition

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
      "dct:title": "Purchase approval"
    },
    {
      "@id": "ex:source/policy",
      "@type": "dct:BibliographicResource",
      "dct:identifier": "policy",
      "dct:title": "Sample purchasing policy",
      "dct:references": "/purchase-approval.md"
    },
    {
      "@id": "ex:amount",
      "@type": [
        "owl:DatatypeProperty",
        "owl:FunctionalProperty"
      ],
      "rdfs:label": "Amount (JPY)",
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
      "rdfs:label": "Within budget?",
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
      "skos:prefLabel": "Eligible for fast-track approval",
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

## Test cases and expected results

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
